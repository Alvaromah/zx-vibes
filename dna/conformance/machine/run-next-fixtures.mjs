#!/usr/bin/env node
// Runs ZX Spectrum Next machine fixtures against @zx-vibes/machine
// (dna/domain/next-machine.md, ADR-0034). One fixture kind, "next-machine":
// builds createNextMachine(setup), applies operations (NextReg writes, memory
// writes, instruction steps, frames), then asserts the named registers, NextRegs,
// window memory, RAM page spot values, clock and totals.
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const thisDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(thisDir, "..", "..", "..");
const defaultModule = path.join(repoRoot, "packages", "machine", "src", "index.mjs");

function parseArgs(argv) {
  const options = { fixtures: thisDir, modulePath: defaultModule, quiet: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--fixtures") options.fixtures = path.resolve(argv[++i] ?? "");
    else if (arg === "--module") options.modulePath = path.resolve(argv[++i] ?? "");
    else if (arg === "--quiet") options.quiet = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else throw new Error(`unknown argument: ${arg}`);
  }
  return options;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function parseNum(value, label) {
  if (typeof value === "number") return value;
  assert(typeof value === "string" && /^(0x)?[0-9a-fA-F]+$/.test(value), `${label}: not a numeric/hex value: ${JSON.stringify(value)}`);
  return Number.parseInt(value.replace(/^0x/i, ""), 16);
}

function hexByte(n) {
  return (n & 0xff).toString(16).toUpperCase().padStart(2, "0");
}

function bytesFromHex(text, label) {
  assert(typeof text === "string" && text.length % 2 === 0, `${label}: must be an even-length hex string`);
  const out = new Uint8Array(text.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = parseNum(text.slice(i * 2, i * 2 + 2), label);
  return out;
}

function buildMachine(module, setup = {}, caseName) {
  const options = {};
  if (setup.registers) {
    options.registers = {};
    for (const [name, value] of Object.entries(setup.registers)) {
      options.registers[name] = parseNum(value, `${caseName}.setup.registers.${name}`);
    }
  }
  if (setup.nextRegs) {
    const regs = new Uint8Array(256);
    for (const [reg, value] of Object.entries(setup.nextRegs)) {
      regs[parseNum(reg, `${caseName}.setup.nextRegs key`)] = parseNum(value, `${caseName}.setup.nextRegs value`);
    }
    options.nextRegs = regs;
  }
  if (setup.romHex) {
    const rom = new Uint8Array(0x4000);
    const data = bytesFromHex(setup.romHex, `${caseName}.setup.romHex`);
    rom.set(data.subarray(0, 0x4000));
    options.rom = rom;
  }
  if (setup.clock !== undefined) options.clock = parseNum(setup.clock, `${caseName}.setup.clock`);
  const machine = module.createNextMachine(options);
  const ioReads = new Map();
  for (const [port, value] of Object.entries(setup.ioReads ?? {})) {
    ioReads.set(parseNum(port, `${caseName}.setup.ioReads port`) & 0xffff, parseNum(value, `${caseName}.setup.ioReads value`));
  }
  machine.io = { read: (port) => ioReads.get(port & 0xffff) ?? 0xff, write: () => {} };
  for (const [bank, dataHex] of Object.entries(setup.banks ?? {})) {
    machine.loadBank(parseNum(bank, `${caseName}.setup.banks key`), bytesFromHex(dataHex, `${caseName}.setup.banks[${bank}]`));
  }
  for (const [addr, dataHex] of Object.entries(setup.memory ?? {})) {
    const data = bytesFromHex(dataHex, `${caseName}.setup.memory[${addr}]`);
    let pointer = parseNum(addr, `${caseName}.setup.memory address`);
    for (const byte of data) {
      machine.memory[pointer & 0xffff] = byte;
      pointer += 1;
    }
  }
  for (const page of setup.pageWrites ?? []) {
    machine.writePage(
      parseNum(page.page, `${caseName}.setup.pageWrites page`),
      bytesFromHex(page.bytesHex, `${caseName}.setup.pageWrites bytesHex`),
      page.offset === undefined ? 0 : parseNum(page.offset, `${caseName}.setup.pageWrites offset`),
    );
  }
  return machine;
}

function compareCase(caseName, expected, machine, result, failures) {
  const regPairs = [["registers", machine.registers], ["nextRegs", machine.nextRegs]];
  for (const [key, source] of regPairs) {
    for (const [name, value] of Object.entries(expected[key] ?? {})) {
      const index = key === "nextRegs" ? parseNum(name, `${caseName}.expected.nextRegs key`) : name;
      const want = parseNum(value, `${caseName}.expected.${key}.${name}`);
      const got = source[index] ?? 0;
      if (got !== want) {
        failures.push(`${caseName}: ${key}[${name}] = 0x${got.toString(16).toUpperCase()}, expected 0x${want.toString(16).toUpperCase()}`);
      }
    }
  }
  for (const [addr, dataHex] of Object.entries(expected.memory ?? {})) {
    const want = bytesFromHex(dataHex, `${caseName}.expected.memory[${addr}]`);
    let pointer = parseNum(addr, `${caseName}.expected.memory address`);
    for (const wantByte of want) {
      const got = machine.memory[pointer & 0xffff];
      if (got !== wantByte) {
        failures.push(`${caseName}: memory[0x${(pointer & 0xffff).toString(16).toUpperCase().padStart(4, "0")}] = ${hexByte(got)}, expected ${hexByte(wantByte)}`);
      }
      pointer += 1;
    }
  }
  for (const spot of expected.pages ?? []) {
    const page = parseNum(spot.page, `${caseName}.expected.pages page`);
    const offset = spot.offset === undefined ? 0 : parseNum(spot.offset, `${caseName}.expected.pages offset`);
    const want = parseNum(spot.value, `${caseName}.expected.pages value`);
    const got = machine.readPage(page, offset);
    if (got !== want) {
      failures.push(`${caseName}: page ${page} offset 0x${offset.toString(16)} = ${hexByte(got)}, expected ${hexByte(want)}`);
    }
  }
  for (const [label, actual] of [
    ["clock", machine.clock],
    ["tStatesTotal", machine.tStatesTotal],
    ["frameTStates", machine.frameTStates],
    ["cpuClockHz", machine.cpuClockHz()],
    ["halted", machine.halted],
    ["accepted", result?.accepted],
    ["tStates", result?.tStates],
  ]) {
    if (expected[label] === undefined) continue;
    const want = typeof expected[label] === "boolean" ? expected[label] : parseNum(expected[label], `${caseName}.expected.${label}`);
    if (actual !== want) failures.push(`${caseName}: ${label} = ${actual}, expected ${want}`);
  }
}

function applyOps(machine, ops, caseName) {
  let result;
  for (const step of ops ?? []) {
    switch (step.op) {
      case "writeNextReg":
        machine.writeNextReg(parseNum(step.reg, `${caseName}.${step.op}.reg`), parseNum(step.value, `${caseName}.${step.op}.value`));
        break;
      case "writeMem": {
        const data = bytesFromHex(step.bytesHex, `${caseName}.${step.op}.bytesHex`);
        let pointer = parseNum(step.addr, `${caseName}.${step.op}.addr`);
        for (const byte of data) {
          machine.memory[pointer & 0xffff] = byte;
          pointer += 1;
        }
        break;
      }
      case "step": {
        const count = step.count === undefined ? 1 : parseNum(step.count, `${caseName}.${step.op}.count`);
        for (let i = 0; i < count; i += 1) result = machine.stepInstruction();
        break;
      }
      case "runFrame":
        result = machine.runFrame();
        break;
      default:
        throw new Error(`${caseName}: unknown operation ${JSON.stringify(step.op)}`);
    }
  }
  return result;
}

async function collectJson(target) {
  const info = await stat(target);
  if (info.isFile()) return [target];
  const out = [];
  for (const entry of (await readdir(target, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(target, entry.name);
    if (entry.isDirectory()) out.push(...(await collectJson(p)));
    else if (entry.name.endsWith(".json")) out.push(p);
  }
  return out;
}

export async function runNextFixtures(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  if (options.help) {
    console.log("Usage: node dna/conformance/machine/run-next-fixtures.mjs [--fixtures <path>] [--module <path>] [--quiet]");
    return { exitCode: 0 };
  }
  const module = await import(pathToFileURL(options.modulePath).href);
  assert(typeof module.createNextMachine === "function", "module must export createNextMachine()");
  const failures = [];
  let caseCount = 0;
  for (const file of await collectJson(options.fixtures)) {
    const parsed = JSON.parse(await readFile(file, "utf8"));
    for (const fixture of Array.isArray(parsed) ? parsed : [parsed]) {
      if (fixture?.input?.kind !== "next-machine") continue;
      const expectedByName = new Map((fixture.expected?.cases ?? []).map((c) => [c.name, c]));
      for (const testCase of fixture.input.cases ?? []) {
        caseCount += 1;
        const expected = expectedByName.get(testCase.name);
        if (!expected) {
          failures.push(`${fixture.id}/${testCase.name}: missing expected case`);
          continue;
        }
        try {
          const machine = buildMachine(module, testCase.setup, testCase.name);
          const result = applyOps(machine, testCase.operations, testCase.name);
          compareCase(testCase.name, expected, machine, result, failures);
        } catch (error) {
          failures.push(`${testCase.name}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
  }
  if (failures.length > 0) {
    console.error(`Next machine fixtures: ${failures.length} failure(s)`);
    for (const failure of failures) console.error(`- ${failure}`);
    return { exitCode: 1 };
  }
  if (!options.quiet) console.log(`Next machine fixtures: ${caseCount} case(s) passed`);
  return { exitCode: 0 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runNextFixtures().then((result) => { process.exitCode = result.exitCode; }).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  });
}
