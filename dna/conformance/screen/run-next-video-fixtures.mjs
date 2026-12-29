#!/usr/bin/env node
// Runs ZX Spectrum Next video fixtures against @zx-vibes/machine
// (dna/domain/next-video.md, ADR-0035). Covers NextReg palette protocol
// 0x40/0x41/0x43/0x44, clip windows, ULA/ULANext 9-bit colours, Layer 2
// 256x192/320x256/640x256 mapping/scroll/clip/palette offset/transparency,
// priority/mixing compositor, fallback colour and the nexload boot defaults.
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const thisDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(thisDir, "..", "..", "..");
const defaultModule = path.join(repoRoot, "packages", "machine", "src", "index.mjs");
const defaultFixture = path.join(thisDir, "next-video.json");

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
  assert(typeof value === "string" && /^(0x)?[0-9a-fA-F]+$/.test(value), `${label}: not numeric/hex: ${JSON.stringify(value)}`);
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

function applySetup(module, machine, setup = {}) {
  if (setup.loaderDefaults) module.applyNexLoaderDefaults(machine);
  for (const bank of setup.bankWrites ?? []) {
    const bankNumber = parseNum(bank.bank, "bankWrites.bank");
    const offset = parseNum(bank.offset ?? 0, "bankWrites.offset");
    machine.bankBytes(bankNumber).set(bytesFromHex(bank.bytesHex, "bankWrites.bytesHex"), offset);
  }
}

function applyOperation(module, machine, op) {
  if (op.op === "writeNextReg") {
    machine.writeNextReg(parseNum(op.reg, "reg"), parseNum(op.value, "value"));
  } else if (op.op === "writeBank") {
    const bank = parseNum(op.bank, "bank");
    const offset = parseNum(op.offset ?? 0, "offset");
    machine.bankBytes(bank).set(bytesFromHex(op.bytesHex, "bytesHex"), offset);
  } else if (op.op === "writePort") {
    const port = parseNum(op.port, "port");
    const value = parseNum(op.value, "value");
    machine._busIo.write(port, value);
  } else {
    throw new Error(`unknown op ${JSON.stringify(op.op)}`);
  }
}

function checkCase(module, fixtureCase, expected) {
  const machine = module.createNextMachine();
  applySetup(module, machine, fixtureCase.setup);
  for (const op of fixtureCase.operations ?? []) applyOperation(module, machine, op);
  const failures = [];
  if (expected.nextRegs) {
    for (const [regText, wantText] of Object.entries(expected.nextRegs)) {
      const reg = parseNum(regText, "nextRegs.key");
      const want = parseNum(wantText, "nextRegs.value");
      const actual = module.readNextReg(machine, reg);
      if (actual !== want) failures.push(`nextReg[0x${reg.toString(16)}] = 0x${actual.toString(16)}, expected 0x${want.toString(16)}`);
    }
  }
  if (expected.clips) {
    const actual = machine.video.clips.map((clip) => [clip.x1, clip.x2, clip.y1, clip.y2]);
    if (!deepEqual(actual, expected.clips)) {
      failures.push(`clips = ${JSON.stringify(actual)}, expected ${JSON.stringify(expected.clips)}`);
    }
  }
  if (expected.paletteEntries) {
    for (const entry of expected.paletteEntries) {
      const actual = module.paletteEntry(machine.video, machine.nextRegs, entry.layer, parseNum(entry.index, "index"));
      const want = parseNum(entry.entry, "entry");
      if (actual !== want) failures.push(`palette ${entry.layer}[0x${parseNum(entry.index, "index").toString(16)}] = 0x${actual.toString(16)}, expected 0x${want.toString(16)}`);
    }
  }
  if (expected.sampleLayer2) {
    for (const sample of expected.sampleLayer2) {
      const x = parseNum(sample.x, "sampleLayer2.x");
      const y = parseNum(sample.y, "sampleLayer2.y");
      const half = sample.half === undefined ? 0 : parseNum(sample.half, "sampleLayer2.half");
      const actual = module.sampleLayer2Pixel(machine, x, y, half);
      const want = sample.expect === null ? null : {
        colour: parseNum(sample.expect.colour, "sampleLayer2.colour"),
        priority: Boolean(sample.expect.priority),
      };
      if (!deepEqual(actual, want)) failures.push(`sampleLayer2(${x},${y},${half}) = ${JSON.stringify(actual)}, expected ${JSON.stringify(want)}`);
    }
  }
  if (expected.ulaPixels) {
    for (const pixel of expected.ulaPixels) {
      const x = parseNum(pixel.x, "ulaPixels.x");
      const y = parseNum(pixel.y, "ulaPixels.y");
      const frame = pixel.frame === undefined ? 0 : parseNum(pixel.frame, "ulaPixels.frame");
      const actual = module.renderUlaPixel(machine, x, y, frame);
      const want = pixel.expect === null ? null : parseNum(pixel.expect, "ulaPixels.expect");
      if (actual !== want) failures.push(`ulaPixels(${x},${y},frame ${frame}) = ${actual}, expected ${want}`);
    }
  }
  if (expected.framePixels) {
    const frame = expected.frame === undefined ? 0 : parseNum(expected.frame, "frame");
    const image = module.renderNextFrame(machine, { frame });
    for (const pixel of expected.framePixels) {
      const x = parseNum(pixel.x, "framePixels.x");
      const y = parseNum(pixel.y, "framePixels.y");
      const offset = (y * image.width + x) * 4;
      const actual = Array.from(image.data.slice(offset, offset + 4));
      if (!deepEqual(actual, pixel.rgba)) failures.push(`frame pixel (${x},${y}) = ${JSON.stringify(actual)}, expected ${JSON.stringify(pixel.rgba)}`);
    }
  }
  if (expected.borderRgb) {
    const actual = module.nextBorderRgb(machine);
    if (!deepEqual(actual, expected.borderRgb)) failures.push(`borderRgb = ${JSON.stringify(actual)}, expected ${JSON.stringify(expected.borderRgb)}`);
  }
  return failures;
}

export async function runNextVideoFixtures(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  if (options.help) {
    console.log("Usage: node dna/conformance/screen/run-next-video-fixtures.mjs [--module <path>] [--fixtures <path>] [--quiet]");
    return { exitCode: 0 };
  }
  const module = await import(pathToFileURL(options.modulePath).href);
  const files = await collectFixtureFiles(options.fixtures);
  const failures = [];
  let caseCount = 0;
  for (const file of files) {
    const fixture = JSON.parse(await readFile(file, "utf8"));
    if (fixture?.input?.kind !== "next-video-query") continue;
    const expectedByName = new Map((fixture.expected?.cases ?? []).map((item) => [item.name, item]));
    for (const fixtureCase of fixture.input.cases ?? []) {
      caseCount += 1;
      const expected = expectedByName.get(fixtureCase.name);
      if (!expected) {
        failures.push(`${fixture.id}/${fixtureCase.name}: missing expected case`);
        continue;
      }
      try {
        const caseFailures = checkCase(module, fixtureCase, expected);
        for (const failure of caseFailures) failures.push(`${fixture.id}/${fixtureCase.name}: ${failure}`);
      } catch (error) {
        failures.push(`${fixture.id}/${fixtureCase.name}: threw ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  if (failures.length > 0) {
    for (const failure of failures) console.error(`FAIL ${failure}`);
    console.error(`\n${failures.length} failure(s) across ${caseCount} case(s)`);
    return { exitCode: 1 };
  }
  if (!options.quiet) console.log(`OK ${caseCount} Next video case(s)`);
  return { exitCode: 0 };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const result = await runNextVideoFixtures(process.argv.slice(2));
  process.exit(result.exitCode);
}
