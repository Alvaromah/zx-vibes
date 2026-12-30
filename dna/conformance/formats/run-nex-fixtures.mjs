#!/usr/bin/env node
// Runs `.nex` format fixtures against @zx-vibes/machine (dna/domain/nex-format.md,
// ADR-0034). Cases write a V1.2 image (writeNex), optionally patch/truncate it or
// insert official loading-screen blocks, then read it back with readNex and assert
// the header, bank order/data, optional blocks, or a rejection message.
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
  assert(typeof value === "string" && /^(0x)?[0-9a-fA-F]+$/.test(value), `${label}: not numeric/hex: ${JSON.stringify(value)}`);
  return Number.parseInt(value.replace(/^0x/i, ""), 16);
}

function bytesFromHex(text, label) {
  assert(typeof text === "string" && text.length % 2 === 0, `${label}: must be even-length hex`);
  const out = new Uint8Array(text.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = parseNum(text.slice(i * 2, i * 2 + 2), label);
  return out;
}

function hexOf(bytes) {
  return Buffer.from(bytes).toString("hex").toUpperCase();
}

function buildImage(module, spec = {}) {
  const banks = (spec.banks ?? []).map((entry) => ({
    bank: parseNum(entry.bank, "bank"),
    data: bytesFromHex(entry.bytesHex ?? "", "bank bytesHex"),
  }));
  const image = {
    banks,
    pc: parseNum(spec.pc ?? "8000", "pc"),
    sp: spec.sp === undefined ? undefined : parseNum(spec.sp, "sp"),
    border: spec.border === undefined ? undefined : parseNum(spec.border, "border"),
    ramRequired: spec.ramRequired,
    entryBank: spec.entryBank === undefined ? undefined : parseNum(spec.entryBank, "entryBank"),
    preserveNextRegs: spec.preserveNextRegs,
  };
  for (const key of Object.keys(image)) if (image[key] === undefined) delete image[key];
  let bytes = module.writeNex(image);
  if (spec.patch) {
    bytes = bytes.slice();
    for (const patch of spec.patch) {
      const offset = parseNum(patch.offset, "patch offset");
      const data = bytesFromHex(patch.bytesHex, "patch bytesHex");
      bytes.set(data, offset);
    }
  }
  if (spec.blocks) {
    const flags = parseNum(spec.blocks.flags, "blocks.flags");
    bytes = bytes.slice();
    const header = bytes.slice(0, 512);
    header[10] = flags;
    const blocks = [];
    const palettePresent = (flags & 128) === 0 && ((flags & 1) !== 0 || (flags & 4) !== 0);
    if (palettePresent) {
      const palette = new Uint8Array(512);
      if (spec.blocks.paletteFill !== undefined) {
        palette.fill(parseNum(spec.blocks.paletteFill, "paletteFill"));
      }
      blocks.push(palette);
    }
    for (const block of module.NEX_LOADING_SCREEN_BLOCKS) {
      if ((flags & block.flag) === 0) continue;
      const data = new Uint8Array(block.size);
      const fill = spec.blocks.screenFill?.[block.kind];
      if (fill !== undefined) data.fill(parseNum(fill, `screenFill.${block.kind}`));
      blocks.push(data);
    }
    const bankData = bytes.subarray(512);
    const total = 512 + blocks.reduce((n, b) => n + b.length, 0) + bankData.length;
    const joined = new Uint8Array(total);
    joined.set(header, 0);
    let offset = 512;
    for (const block of blocks) {
      joined.set(block, offset);
      offset += block.length;
    }
    joined.set(bankData, offset);
    bytes = joined;
  }
  if (spec.truncate !== undefined) {
    bytes = bytes.slice(0, parseNum(spec.truncate, "truncate"));
  }
  return bytes;
}

function checkExpectations(caseName, expected, parsed, failures) {
  const h = parsed.header;
  for (const field of ["version", "ramRequired", "border", "sp", "pc", "entryBank", "preserveNextRegs", "loadScreenFlags"]) {
    if (expected.header?.[field] === undefined) continue;
    const raw = expected.header[field];
    const want = field === "version"
      ? raw
      : typeof raw === "boolean"
        ? raw
        : parseNum(raw, `${caseName}.expected.header.${field}`);
    if (h[field] !== want) failures.push(`${caseName}: header.${field} = ${JSON.stringify(h[field])}, expected ${JSON.stringify(want)}`);
  }
  if (expected.headerBytes) {
    for (const [offsetText, wantHex] of Object.entries(expected.headerBytes)) {
      const offset = /^[0-9]+$/.test(offsetText) ? Number(offsetText) : parseNum(offsetText, `${caseName}.expected.headerBytes offset`);
      const want = bytesFromHex(wantHex, `${caseName}.expected.headerBytes[${offsetText}]`);
      for (let i = 0; i < want.length; i += 1) {
        if (parsed.__rawHeader[offset + i] !== want[i]) {
          failures.push(`${caseName}: raw byte ${offset + i} = ${parsed.__rawHeader[offset + i]}, expected ${want[i]}`);
        }
      }
    }
  }
  if (expected.bankOrder) {
    const got = parsed.banks.map((b) => b.bank);
    if (got.join(",") !== expected.bankOrder.join(",")) {
      failures.push(`${caseName}: bank order [${got.join(",")}], expected [${expected.bankOrder.join(",")}]`);
    }
  }
  for (const bank of expected.banks ?? []) {
    const wantBank = parseNum(bank.bank, "bank");
    const got = parsed.banks.find((b) => b.bank === wantBank);
    if (!got) {
      failures.push(`${caseName}: missing bank ${wantBank}`);
      continue;
    }
    if (bank.length !== undefined && got.data.length !== parseNum(bank.length, "bank length")) {
      failures.push(`${caseName}: bank ${wantBank} length ${got.data.length}, expected ${parseNum(bank.length, "bank length")}`);
    }
    if (bank.prefixHex !== undefined) {
      const want = bytesFromHex(bank.prefixHex, "bank prefix");
      for (let i = 0; i < want.length; i += 1) {
        if (got.data[i] !== want[i]) failures.push(`${caseName}: bank ${wantBank} byte ${i} = ${got.data[i]}, expected ${want[i]}`);
      }
    }
  }
  if (expected.palette) {
    if (!parsed.palette) failures.push(`${caseName}: missing palette block`);
    else {
      const want = parseNum(expected.palette.firstByte, "palette firstByte");
      if (parsed.palette[0] !== want) failures.push(`${caseName}: palette[0] = ${parsed.palette[0]}, expected ${want}`);
      if (expected.palette.size !== undefined && parsed.palette.length !== expected.palette.size) {
        failures.push(`${caseName}: palette size ${parsed.palette.length}, expected ${expected.palette.size}`);
      }
    }
  }
  if (expected.screens) {
    const got = parsed.screens ?? [];
    if (got.length !== expected.screens.length) {
      failures.push(`${caseName}: ${got.length} screen block(s), expected ${expected.screens.length}`);
    } else {
      for (let i = 0; i < expected.screens.length; i += 1) {
        if (got[i].kind !== expected.screens[i].kind) {
          failures.push(`${caseName}: screen[${i}].kind = ${got[i].kind}, expected ${expected.screens[i].kind}`);
        }
        if (got[i].data.length !== expected.screens[i].size) {
          failures.push(`${caseName}: screen[${i}].data length = ${got[i].data.length}, expected ${expected.screens[i].size}`);
        }
        if (expected.screens[i].firstByte !== undefined && got[i].data[0] !== parseNum(expected.screens[i].firstByte, "screen firstByte")) {
          failures.push(`${caseName}: screen[${i}] first byte = ${got[i].data[0]}, expected ${parseNum(expected.screens[i].firstByte, "screen firstByte")}`);
        }
      }
    }
  }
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

export async function runNexFixtures(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  if (options.help) {
    console.log("Usage: node dna/conformance/formats/run-nex-fixtures.mjs [--fixtures <path>] [--module <path>] [--quiet]");
    return { exitCode: 0 };
  }
  const module = await import(pathToFileURL(options.modulePath).href);
  assert(typeof module.readNex === "function" && typeof module.writeNex === "function", "module must export readNex/writeNex");
  const failures = [];
  let caseCount = 0;
  for (const file of await collectJson(options.fixtures)) {
    const parsed = JSON.parse(await readFile(file, "utf8"));
    for (const fixture of Array.isArray(parsed) ? parsed : [parsed]) {
      if (fixture?.input?.kind !== "nex-format") continue;
      const expectedByName = new Map((fixture.expected?.cases ?? []).map((c) => [c.name, c]));
      for (const testCase of fixture.input.cases ?? []) {
        caseCount += 1;
        const expected = expectedByName.get(testCase.name);
        if (!expected) {
          failures.push(`${fixture.id}/${testCase.name}: missing expected case`);
          continue;
        }
        const bytes = buildImage(module, testCase);
        if (expected.errorContains !== undefined) {
          let message;
          try {
            module.readNex(bytes);
          } catch (error) {
            message = error instanceof Error ? error.message : String(error);
          }
          if (message === undefined) failures.push(`${testCase.name}: readNex accepted the image, expected /${expected.errorContains}/`);
          else if (!new RegExp(expected.errorContains, "i").test(message)) {
            failures.push(`${testCase.name}: readNex rejected with "${message}", expected /${expected.errorContains}/i`);
          }
          continue;
        }
        try {
          const image = module.readNex(bytes);
          image.__rawHeader = bytes.slice(0, 512);
          checkExpectations(testCase.name, expected, image, failures);
        } catch (error) {
          failures.push(`${testCase.name}: readNex threw: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
  }
  if (failures.length > 0) {
    console.error(`NEX format fixtures: ${failures.length} failure(s)`);
    for (const failure of failures) console.error(`- ${failure}`);
    return { exitCode: 1 };
  }
  if (!options.quiet) console.log(`NEX format fixtures: ${caseCount} case(s) passed`);
  return { exitCode: 0 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runNexFixtures().then((result) => { process.exitCode = result.exitCode; }).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  });
}
