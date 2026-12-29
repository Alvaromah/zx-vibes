#!/usr/bin/env node
// Runs ZX Spectrum Next advanced-video fixtures (M4, ADR-0036): sprites, tilemap,
// copper, raster line interrupts, LoRes/Radastan, Timex modes, Layer 2 port 0x123B
// paging and the M4 compositor (orders, stencil, blending, priority colour).
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const thisDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(thisDir, "..", "..", "..");
const defaultModule = path.join(repoRoot, "packages", "machine", "src", "index.mjs");
const defaultFixture = path.join(thisDir, "next-advanced-video.json");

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

function parseFloatLike(value, label) {
  if (typeof value === "number") return value;
  assert(typeof value === "string", `${label}: not numeric: ${JSON.stringify(value)}`);
  return Number(value);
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

function mergeSetup(base = {}, extra = {}) {
  const merged = { ...base, ...extra };
  for (const key of ["bankWrites", "fillBank", "spritePatterns"]) {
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
    const value = parseNum(fill.value, "fillBank.value");
    bank.fill(value & 0xff, offset, offset + length);
  }
  for (const bank of setup.bankWrites ?? []) {
    const bankNumber = parseNum(bank.bank, "bankWrites.bank");
    const offset = parseNum(bank.offset ?? 0, "bankWrites.offset");
    machine.bankBytes(bankNumber).set(bytesFromHex(bank.bytesHex, "bankWrites.bytesHex"), offset);
  }
  if (setup.fillSpritePatterns !== undefined) {
    machine.video.sprites.patterns.fill(parseNum(setup.fillSpritePatterns, "fillSpritePatterns") & 0xff);
  }
  for (const item of setup.spritePatterns ?? []) {
    const offset = parseNum(item.offset, "spritePatterns.offset");
    machine.video.sprites.patterns.set(bytesFromHex(item.bytesHex, "spritePatterns.bytesHex"), offset);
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
    const bank = parseNum(op.bank, "bank");
    const offset = parseNum(op.offset ?? 0, "offset");
    machine.bankBytes(bank).set(bytesFromHex(op.bytesHex, "bytesHex"), offset);
  } else if (op.op === "writePort") {
    machine._busIo.write(parseNum(op.port, "port"), parseNum(op.value, "value"));
  } else if (op.op === "writeMem") {
    writeMemoryBytes(machine, parseNum(op.address, "address"), bytesFromHex(op.bytesHex, "bytesHex"));
  } else if (op.op === "setRegisters") {
    for (const [name, value] of Object.entries(op.registers ?? {})) {
      machine.registers[name] = parseNum(value, `setRegisters.${name}`);
    }
  } else if (op.op === "runFrames") {
    let accepted = 0;
    for (let i = 0; i < (op.count ?? 1); i += 1) accepted += machine.runFrame().accepted;
    runState.accepted += accepted;
  } else if (op.op === "stepInstructions") {
    for (let i = 0; i < (op.count ?? 1); i += 1) machine.stepInstruction();
  } else if (op.op === "advanceVideo") {
    machine.advanceVideo(parseNum(op.tStates, "advanceVideo.tStates"));
  } else if (op.op === "writeSpritePattern") {
    const offset = parseNum(op.offset, "writeSpritePattern.offset");
    machine.video.sprites.patterns.set(bytesFromHex(op.bytesHex, "writeSpritePattern.bytesHex"), offset);
  } else if (op.op === "renderFrame") {
    module.renderNextFrame(machine, { useSnapshots: true });
  } else {
    throw new Error(`unknown op ${JSON.stringify(op.op)}`);
  }
}

function checkCase(module, fixtureCase, expected) {
  const machine = module.createNextMachine();
  const runState = { accepted: 0 };
  applySetup(module, machine, fixtureCase.setup);
  for (const op of fixtureCase.operations ?? []) applyOperation(module, machine, op, runState);
  const failures = [];
  if (expected.nextRegs) {
    for (const [regText, wantText] of Object.entries(expected.nextRegs)) {
      const reg = parseNum(regText, "nextRegs.key");
      const want = parseNum(wantText, "nextRegs.value");
      const actual = module.readNextReg(machine, reg);
      if (actual !== want) failures.push(`nextReg[0x${reg.toString(16)}] = 0x${actual.toString(16)}, expected 0x${want.toString(16)}`);
    }
  }
  if (expected.runAccepted !== undefined && runState.accepted !== expected.runAccepted) {
    failures.push(`runAccepted = ${runState.accepted}, expected ${expected.runAccepted}`);
  }
  if (expected.clips) {
    const actual = machine.video.clips.map((clip) => [clip.x1, clip.x2, clip.y1, clip.y2]);
    if (!deepEqual(actual, expected.clips)) failures.push(`clips = ${JSON.stringify(actual)}, expected ${JSON.stringify(expected.clips)}`);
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
      const actual = module.sampleLayer2Pixel(machine, parseNum(sample.x, "x"), parseNum(sample.y, "y"), sample.half === undefined ? 0 : parseNum(sample.half, "half"));
      const want = sample.expect === null ? null : { colour: parseNum(sample.expect.colour, "colour"), priority: Boolean(sample.expect.priority) };
      if (!deepEqual(actual, want)) failures.push(`sampleLayer2(${sample.x},${sample.y}) = ${JSON.stringify(actual)}, expected ${JSON.stringify(want)}`);
    }
  }
  if (expected.sampleTilemap) {
    for (const sample of expected.sampleTilemap) {
      const actual = module.sampleTilemapPixel(machine, parseNum(sample.x, "x"), parseNum(sample.y, "y"), sample.half === undefined ? 0 : parseNum(sample.half, "half"));
      const want = sample.expect === null ? null : { colour: parseNum(sample.expect.colour, "colour"), aboveUla: Boolean(sample.expect.aboveUla) };
      if (!deepEqual(actual, want)) failures.push(`sampleTilemap(${sample.x},${sample.y},${sample.half ?? 0}) = ${JSON.stringify(actual)}, expected ${JSON.stringify(want)}`);
    }
  }
  if (expected.sampleSprites) {
    for (const sample of expected.sampleSprites) {
      const options = sample.trackStatus === undefined ? {} : { trackStatus: Boolean(sample.trackStatus) };
      const actual = module.sampleSpritesPixel(machine, parseNum(sample.x, "x"), parseNum(sample.y, "y"), options);
      const want = sample.expect === null ? null : {
        colour: parseNum(sample.expect.colour, "colour"),
        index: parseNum(sample.expect.index, "index"),
      };
      if (!deepEqual(actual, want)) failures.push(`sampleSprites(${sample.x},${sample.y}) = ${JSON.stringify(actual)}, expected ${JSON.stringify(want)}`);
    }
  }
  if (expected.resolvedSprites) {
    const resolved = module.resolveSprites(machine);
    for (const item of expected.resolvedSprites) {
      const index = parseNum(item.index, "resolvedSprites.index");
      const actual = resolved[index];
      if (item.expect === null) {
        if (actual !== null) failures.push(`resolvedSprites[${index}] = ${JSON.stringify(actual)}, expected null`);
      } else {
        for (const [key, value] of Object.entries(item.expect)) {
          const want = typeof value === "boolean" ? value : parseNum(value, `resolvedSprites.${key}`);
          if (actual === null || actual[key] !== want) {
            failures.push(`resolvedSprites[${index}].${key} = ${actual === null ? "null" : JSON.stringify(actual[key])}, expected ${JSON.stringify(want)}`);
          }
        }
      }
    }
  }
  if (expected.spriteAttributes) {
    for (const item of expected.spriteAttributes) {
      const index = parseNum(item.index, "spriteAttributes.index");
      const actual = [0, 1, 2, 3, 4].map((b) => module.readSpriteAttribute(machine.video.sprites, index, b));
      const want = Array.from(bytesFromHex(item.bytesHex, "spriteAttributes.bytesHex"));
      if (!deepEqual(actual, want)) failures.push(`spriteAttributes[${index}] = ${JSON.stringify(actual)}, expected ${JSON.stringify(want)}`);
    }
  }
  if (expected.ulaPixels) {
    for (const pixel of expected.ulaPixels) {
      const actual = module.renderUlaPixel(
        machine,
        parseNum(pixel.x, "x"),
        parseNum(pixel.y, "y"),
        pixel.frame === undefined ? 0 : parseNum(pixel.frame, "frame"),
        pixel.half === undefined ? 0 : parseNum(pixel.half, "half"),
        Boolean(pixel.ignoreDisable),
      );
      const want = pixel.expect === null ? null : parseNum(pixel.expect, "expect");
      if (actual !== want) failures.push(`ulaPixels(${pixel.x},${pixel.y},half ${pixel.half ?? 0}) = ${actual}, expected ${want}`);
    }
  }
  if (expected.framePixels) {
    const frame = expected.frame === undefined ? 0 : parseNum(expected.frame, "frame");
    const image = module.renderNextFrame(machine, {
      frame,
      useSnapshots: expected.useSnapshots === undefined ? true : Boolean(expected.useSnapshots),
    });
    for (const pixel of expected.framePixels) {
      const x = parseNum(pixel.x, "x");
      const y = parseNum(pixel.y, "y");
      const offset = (y * image.width + x) * 4;
      const actual = Array.from(image.data.slice(offset, offset + 4));
      if (!deepEqual(actual, pixel.rgba)) failures.push(`frame pixel (${x},${y}) = ${JSON.stringify(actual)}, expected ${JSON.stringify(pixel.rgba)}`);
    }
  }
  if (expected.borderRgb) {
    const actual = module.nextBorderRgb(machine);
    if (!deepEqual(actual, expected.borderRgb)) failures.push(`borderRgb = ${JSON.stringify(actual)}, expected ${JSON.stringify(expected.borderRgb)}`);
  }
  if (expected.activeLines) {
    for (const item of expected.activeLines) {
      const actual = module.activeVideoLine(machine);
      const want = parseNum(item.expect, "activeLines.expect");
      if (actual !== want) failures.push(`activeVideoLine = ${actual}, expected ${want}`);
      break;
    }
  }
  if (expected.rasterPositions) {
    for (const item of expected.rasterPositions) {
      const atDots = item.videoDots === undefined
        ? machine.video.videoDots
        : parseFloatLike(item.videoDots, "videoDots");
      const actual = module.rasterPosition(machine.video, atDots);
      if (!deepEqual(actual, item.expect)) failures.push(`rasterPosition(${atDots}) = ${JSON.stringify(actual)}, expected ${JSON.stringify(item.expect)}`);
    }
  }
  if (expected.interruptActiveAt) {
    for (const item of expected.interruptActiveAt) {
      const t = parseFloatLike(item.t, "interruptActiveAt.t");
      const multiplier = item.multiplier === undefined ? machine.cpuMultiplier() : parseNum(item.multiplier, "multiplier");
      const actual = module.nextInterruptActive(machine, t, multiplier);
      if (actual !== Boolean(item.expect)) failures.push(`interruptActiveAt(${t}) = ${actual}, expected ${Boolean(item.expect)}`);
    }
  }
  if (expected.copperWait) {
    for (const item of expected.copperWait) {
      const atDots = item.atDots === undefined ? machine.video.videoDots : parseFloatLike(item.atDots, "copperWait.atDots");
      const actual = module.copperWaitTime(
        machine.video,
        parseNum(item.line, "copperWait.line"),
        parseNum(item.h, "copperWait.h"),
        atDots,
      );
      const want = item.expect === "Infinity" || item.expect === null ? Infinity : parseFloatLike(item.expect, "copperWait.expect");
      if (!(actual === want || (Number.isFinite(actual) && Number.isFinite(want) && Math.abs(actual - want) < 1e-9))) {
        failures.push(`copperWait(${item.line},${item.h},${atDots}) = ${actual}, expected ${want}`);
      }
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
  if (expected.bankBytes) {
    for (const item of expected.bankBytes) {
      const bank = parseNum(item.bank, "bankBytes.bank");
      const offset = parseNum(item.offset ?? 0, "bankBytes.offset");
      const want = Array.from(bytesFromHex(item.bytesHex, "bankBytes.bytesHex"));
      const actual = Array.from(machine.bankBytes(bank).slice(offset, offset + want.length));
      if (!deepEqual(actual, want)) failures.push(`bank ${bank} offset 0x${offset.toString(16)} = ${JSON.stringify(actual)}, expected ${JSON.stringify(want)}`);
    }
  }
  if (expected.copperMemory) {
    for (const item of expected.copperMemory) {
      const offset = parseNum(item.offset, "copperMemory.offset");
      const want = Array.from(bytesFromHex(item.bytesHex, "copperMemory.bytesHex"));
      const actual = Array.from(machine.video.copper.memory.slice(offset, offset + want.length));
      if (!deepEqual(actual, want)) failures.push(`copperMemory[0x${offset.toString(16)}] = ${JSON.stringify(actual)}, expected ${JSON.stringify(want)}`);
    }
  }
  if (expected.copperState) {
    const actual = {
      addr: machine.video.copper.addr,
      mode: machine.video.copper.mode,
      cpc: machine.video.copper.cpc,
    };
    for (const [key, value] of Object.entries(expected.copperState)) {
      const want = parseNum(value, `copperState.${key}`);
      if (actual[key] !== want) failures.push(`copperState.${key} = ${actual[key]}, expected ${want}`);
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
  return failures;
}

export async function runNextAdvancedVideoFixtures(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  if (options.help) {
    console.log("Usage: node dna/conformance/screen/run-next-advanced-video-fixtures.mjs [--module <path>] [--fixtures <path>] [--quiet]");
    return { exitCode: 0 };
  }
  const module = await import(pathToFileURL(options.modulePath).href);
  const files = await collectFixtureFiles(options.fixtures);
  const failures = [];
  let caseCount = 0;
  for (const file of files) {
    const fixture = JSON.parse(await readFile(file, "utf8"));
    if (fixture?.input?.kind !== "next-advanced-video-query") continue;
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
  if (!options.quiet) console.log(`OK ${caseCount} Next advanced video case(s)`);
  return { exitCode: 0 };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const result = await runNextAdvancedVideoFixtures(process.argv.slice(2));
  process.exit(result.exitCode);
}
