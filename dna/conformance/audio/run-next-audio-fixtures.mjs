#!/usr/bin/env node
// Runs ZX Spectrum Next M5 audio/DMA fixtures against @zx-vibes/machine
// (dna/domain/next-audio.md, ADR-0037): AY/TurboSound (3 PSGs, ports
// 0xFFFD/0xBFFD/0xBFF5, registers, mixer, stereo/mono/pan, hold reset),
// envelope/volume/noise behaviour, 4 DACs and card ports/NextReg mirrors,
// beeper/MIC mixing, DMA memory/IO transfers, Zilog length+1, prescaler burst,
// auto restart, read sequences and deterministic stereo PCM capture.
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const thisDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(thisDir, "..", "..", "..");
const defaultModule = path.join(repoRoot, "packages", "machine", "src", "index.mjs");
const defaultFixture = path.join(thisDir, "next-audio-dma.json");

function parseArgs(argv) {
  const options = { fixtures: defaultFixture, modulePath: defaultModule, quiet: false };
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
  assert(typeof value === "string" && /^(0x)?[0-9a-fA-F]+$/i.test(value), `${label}: not numeric/hex: ${JSON.stringify(value)}`);
  return Number.parseInt(value.replace(/^0x/i, ""), 16);
}

function bytesFromHex(text, label) {
  assert(typeof text === "string" && text.length % 2 === 0, `${label}: must be even-length hex`);
  const out = new Uint8Array(text.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = parseNum(text.slice(i * 2, i * 2 + 2), label);
  return out;
}

async function collectFixtureFiles(target) {
  const info = await stat(target);
  if (info.isFile()) return [target];
  const entries = await readdir(target, { withFileTypes: true });
  const collected = [];
  for (const entry of entries.sort((l, r) => l.name.localeCompare(r.name))) {
    const entryPath = path.join(target, entry.name);
    if (entry.isDirectory()) collected.push(...(await collectFixtureFiles(entryPath)));
    else if (entry.isFile() && entry.name.endsWith(".json")) collected.push(entryPath);
  }
  return collected;
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (Number.isNaN(a) && Number.isNaN(b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((value, i) => deepEqual(value, b[i]));
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    return deepEqual(ka, kb) && ka.every((key) => deepEqual(a[key], b[key]));
  }
  return false;
}

function partialMatch(actual, expected, pathLabel = "") {
  const failures = [];
  if (expected === null || typeof expected !== "object" || Array.isArray(expected)) {
    if (!deepEqual(actual, expected)) failures.push(`${pathLabel} = ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
    return failures;
  }
  for (const [key, value] of Object.entries(expected)) {
    const actualValue = actual === null || actual === undefined ? undefined : actual[key];
    failures.push(...partialMatch(actualValue, value, pathLabel ? `${pathLabel}.${key}` : key));
  }
  return failures;
}

function mergeSetup(base = {}, extra = {}) {
  const merged = { ...base, ...extra };
  for (const key of ["bankWrites", "fillBank"]) {
    if (base[key] !== undefined || extra[key] !== undefined) {
      merged[key] = [...(base[key] ?? []), ...(extra[key] ?? [])];
    }
  }
  return merged;
}

function applySetup(module, machine, setup = {}) {
  if (setup.loaderDefaults) module.applyNexLoaderDefaults(machine);
  if (setup.registers) {
    for (const [name, value] of Object.entries(setup.registers)) {
      machine.registers[name] = parseNum(value, `registers.${name}`);
    }
  }
  for (const fill of setup.fillBank ?? []) {
    const bank = machine.bankBytes(parseNum(fill.bank, "fillBank.bank"));
    const offset = parseNum(fill.offset ?? 0, "fillBank.offset");
    const length = parseNum(fill.length, "fillBank.length");
    bank.fill(parseNum(fill.value, "fillBank.value") & 0xff, offset, offset + length);
  }
  for (const bank of setup.bankWrites ?? []) {
    machine.bankBytes(parseNum(bank.bank, "bankWrites.bank")).set(
      bytesFromHex(bank.bytesHex, "bankWrites.bytesHex"),
      parseNum(bank.offset ?? 0, "bankWrites.offset"),
    );
  }
}

function writeMemoryBytes(machine, address, bytes) {
  let pointer = address;
  for (const byte of bytes) {
    machine.memory[pointer & 0xffff] = byte;
    pointer += 1;
  }
}

function applyOperation(module, machine, op, runState) {
  if (op.op === "writeNextReg") {
    machine.writeNextReg(parseNum(op.reg, "reg"), parseNum(op.value, "value"));
  } else if (op.op === "writeBank") {
    machine.bankBytes(parseNum(op.bank, "bank")).set(
      bytesFromHex(op.bytesHex, "bytesHex"),
      parseNum(op.offset ?? 0, "offset"),
    );
  } else if (op.op === "writePort") {
    machine._busIo.write(parseNum(op.port, "port"), parseNum(op.value, "value"));
  } else if (op.op === "writeMem") {
    writeMemoryBytes(machine, parseNum(op.address, "address"), bytesFromHex(op.bytesHex, "bytesHex"));
  } else if (op.op === "advanceVideo") {
    machine.advanceVideo(parseNum(op.tStates, "tStates"));
  } else if (op.op === "stepInstructions") {
    for (let i = 0; i < (op.count ?? 1); i += 1) machine.stepInstruction();
  } else if (op.op === "runFrames") {
    for (let i = 0; i < (op.count ?? 1); i += 1) machine.runFrame();
  } else if (op.op === "startAudioCapture") {
    module.beginAudioCapture(machine);
  } else if (op.op === "renderPcm") {
    runState.pcm = module.renderNextAudioCapturePcm(machine, parseNum(op.sampleRate ?? 44100, "sampleRate"));
    runState.pcmRate = parseNum(op.sampleRate ?? 44100, "sampleRate");
    module.endAudioCapture(machine);
  } else {
    throw new Error(`unknown op ${JSON.stringify(op.op)}`);
  }
}

function checkCase(module, fixtureCase, expected) {
  const machine = module.createNextMachine();
  const runState = { pcm: null, pcmRate: null };
  applySetup(module, machine, fixtureCase.setup);
  for (const op of fixtureCase.operations ?? []) applyOperation(module, machine, op, runState);
  const failures = [];
  const checkField = (label, actual, want) => failures.push(...partialMatch(actual, want, label));
  if (expected.nextRegs) {
    for (const [regText, wantValue] of Object.entries(expected.nextRegs)) {
      const reg = parseNum(regText, "nextRegs.key");
      const want = parseNum(wantValue, "nextRegs.value");
      const actual = module.readNextReg(machine, reg);
      if (actual !== want) failures.push(`nextReg[0x${reg.toString(16)}] = 0x${actual.toString(16)}, expected 0x${want.toString(16)}`);
    }
  }
  if (expected.ayRegisters) {
    for (const item of expected.ayRegisters) {
      const chip = parseNum(item.chip, "ayRegisters.chip");
      const reg = parseNum(item.reg, "ayRegisters.reg");
      const want = parseNum(item.expect, "ayRegisters.expect");
      const actual = machine.audio.ay.chips[chip]?.regs[reg];
      if (actual !== want) failures.push(`ay chip${chip}.reg${reg} = ${actual}, expected ${want}`);
    }
  }
  if (expected.ayState) {
    const actual = {
      selected: machine.audio.ay.selected,
      pans: [...machine.audio.ay.pans],
    };
    checkField("ayState", actual, expected.ayState);
  }
  if (expected.ayOutputs) {
    for (const item of expected.ayOutputs) {
      const chip = parseNum(item.chip, "ayOutputs.chip");
      const ayMode = (machine.nextRegs[0x06] & 0x03) === 1;
      const actual = module.ayChipOutputs(machine.audio.ay.chips[chip], ayMode);
      const want = item.expect.map((v) => parseNum(v, "ayOutputs.expect"));
      if (!deepEqual(actual, want)) failures.push(`ayOutputs chip${chip} = ${JSON.stringify(actual)}, expected ${JSON.stringify(want)}`);
    }
  }
  if (expected.audioLevels) {
    const actual = module.nextAudioLevels(machine);
    checkField("audioLevels", actual, expected.audioLevels);
  }
  if (expected.dacChannels) {
    const actual = Array.from(machine.audio.dac.channels);
    const want = expected.dacChannels.map((v) => parseNum(v, "dacChannels"));
    if (!deepEqual(actual, want)) failures.push(`dacChannels = ${JSON.stringify(actual)}, expected ${JSON.stringify(want)}`);
  }
  if (expected.dmaState) {
    const dma = machine.dma;
    const actual = {
      directionAtoB: dma.directionAtoB,
      portAIsIO: dma.portAIsIO,
      portBIsIO: dma.portBIsIO,
      portAMode: dma.portAMode,
      portBMode: dma.portBMode,
      portAStart: dma.portAStart,
      portBStart: dma.portBStart,
      blockLength: dma.blockLength,
      mode: dma.mode,
      autoRestart: dma.autoRestart,
      prescaler: dma.prescaler,
      addrA: dma.addrA,
      addrB: dma.addrB,
      transferred: dma.transferred,
      active: dma.active,
      statusEndOfBlock: dma.statusEndOfBlock,
      statusAtLeastOne: dma.statusAtLeastOne,
      nextTransferMaster: dma.nextTransferMaster,
      periodMaster: dma.periodMaster,
      zilogMode: dma.zilogMode,
    };
    for (const [key, wantValue] of Object.entries(expected.dmaState)) {
      const want = typeof wantValue === "boolean" || typeof wantValue === "string" && !/^(0x)?[0-9a-fA-F]+$/i.test(wantValue)
        ? wantValue
        : typeof wantValue === "boolean"
          ? wantValue
          : parseNum(wantValue, `dmaState.${key}`);
      if (actual[key] !== want) failures.push(`dmaState.${key} = ${JSON.stringify(actual[key])}, expected ${JSON.stringify(want)}`);
    }
  }
  if (expected.memoryBytes) {
    for (const item of expected.memoryBytes) {
      const address = parseNum(item.address, "memoryBytes.address");
      const bytes = bytesFromHex(item.bytesHex, "memoryBytes.bytesHex");
      const actual = [];
      for (let i = 0; i < bytes.length; i += 1) actual.push(machine.memory[(address + i) & 0xffff]);
      if (!deepEqual(actual, Array.from(bytes))) failures.push(`memory[0x${address.toString(16)}..] = ${JSON.stringify(actual)}, expected ${JSON.stringify(Array.from(bytes))}`);
    }
  }
  if (expected.portReads) {
    for (const item of expected.portReads) {
      const port = parseNum(item.port, "portReads.port");
      const actual = machine._busIo.read(port) & 0xff;
      const want = parseNum(item.expect, "portReads.expect");
      if (actual !== want) failures.push(`portRead(0x${port.toString(16)}) = 0x${actual.toString(16)}, expected 0x${want.toString(16)}`);
    }
  }
  const needsPcm =
    expected.pcmSamples !== undefined ||
    expected.pcmLength !== undefined ||
    expected.pcmSampleRange !== undefined;
  if (needsPcm && runState.pcm === null) {
    const rate = parseNum(expected.sampleRate ?? 44100, "sampleRate");
    runState.pcm = module.renderNextAudioCapturePcm(machine, rate);
    runState.pcmRate = rate;
    module.endAudioCapture(machine);
  }
  if (expected.pcmLength !== undefined) {
    const actualLength = runState.pcm.length / 2;
    if (actualLength !== expected.pcmLength) failures.push(`pcmLength = ${actualLength}, expected ${expected.pcmLength}`);
  }
  if (expected.pcmSamples) {
    for (const item of expected.pcmSamples) {
      const index = parseNum(item.index, "pcmSamples.index");
      const actual = [runState.pcm[index * 2], runState.pcm[index * 2 + 1]];
      if (!deepEqual(actual, item.expect)) failures.push(`pcm sample ${index} = ${JSON.stringify(actual)}, expected ${JSON.stringify(item.expect)}`);
    }
  }
  if (expected.pcmSampleRange) {
    let min = Infinity;
    let max = -Infinity;
    for (const sample of runState.pcm) {
      if (sample < min) min = sample;
      if (sample > max) max = sample;
    }
    const actual = [min, max];
    if (!deepEqual(actual, expected.pcmSampleRange)) failures.push(`pcmSampleRange = ${JSON.stringify(actual)}, expected ${JSON.stringify(expected.pcmSampleRange)}`);
  }
  return failures;
}

export async function runNextAudioFixtures(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  if (options.help) {
    console.log("Usage: node dna/conformance/audio/run-next-audio-fixtures.mjs [--module <path>] [--fixtures <path>] [--quiet]");
    return { exitCode: 0 };
  }
  const module = await import(pathToFileURL(options.modulePath).href);
  const files = await collectFixtureFiles(options.fixtures);
  const failures = [];
  let caseCount = 0;
  for (const file of files) {
    const fixture = JSON.parse(await readFile(file, "utf8"));
    if (fixture?.input?.kind !== "next-audio-dma-query") continue;
    const expectedByName = new Map((fixture.expected?.cases ?? []).map((item) => [item.name, item]));
    const bases = fixture.input.bases ?? {};
    for (const rawCase of fixture.input.cases ?? []) {
      caseCount += 1;
      const base = rawCase.base ? bases[rawCase.base] : null;
      const fixtureCase = base
        ? {
            ...rawCase,
            setup: mergeSetup(base.setup, rawCase.setup),
            operations: [...(base.operations ?? []), ...(rawCase.operations ?? [])],
          }
        : rawCase;
      const expected = expectedByName.get(fixtureCase.name);
      if (!expected) {
        failures.push(`${fixture.id}/${fixtureCase.name}: missing expected case`);
        continue;
      }
      try {
        const caseFailures = checkCase(module, fixtureCase, expected);
        for (const failure of caseFailures) failures.push(`${fixture.id}/${fixtureCase.name}: ${failure}`);
      } catch (error) {
        failures.push(`${fixture.id}/${fixtureCase.name}: threw ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
      }
    }
  }
  if (failures.length > 0) {
    for (const failure of failures) console.error(`FAIL ${failure}`);
    console.error(`\n${failures.length} failure(s) across ${caseCount} case(s)`);
    return { exitCode: 1 };
  }
  if (!options.quiet) console.log(`OK ${caseCount} Next audio/DMA case(s)`);
  return { exitCode: 0 };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const result = await runNextAudioFixtures(process.argv.slice(2));
  process.exit(result.exitCode);
}
