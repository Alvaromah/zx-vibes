#!/usr/bin/env node
// Validates the machine-readable Z80N (ZX Spectrum Next) opcode domain table
// (dna/domain/z80n-opcodes.yaml). Reuses the Z80 table's normalization step so
// the two tables share one compressed schema; the provenance authority and the
// reserved slot tokens differ (next-spec, and the extra 8-bit value slot `m`).
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import yaml from "js-yaml";
import { normalizeTable } from "./z80-opcodes-check.mjs";

const thisDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(thisDir, "..", "..", "..");
const defaultTablePath = path.join(repoRoot, "dna", "domain", "z80n-opcodes.yaml");

const FULL_FLAGS = ["S", "Z", "5", "H", "3", "PV", "N", "C"];
const FLAG_SET = new Set(FULL_FLAGS);
const SLOT_TOKEN_PARAMS = { n: ["n"], m: ["m"], nn: ["nn-low", "nn-high"] };

function parseArgs(argv) {
  const options = { file: defaultTablePath, quiet: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--file") {
      const value = argv[index + 1];
      if (!value) throw new Error("--file requires a path");
      options.file = path.resolve(value);
      index += 1;
      continue;
    }
    if (arg === "--quiet") {
      options.quiet = true;
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      options.help = true;
      continue;
    }
    throw new Error(`unknown argument: ${arg}`);
  }
  return options;
}

function syntaxSlotParams(canonicalSyntax) {
  const space = canonicalSyntax.indexOf(" ");
  if (space === -1) return [];
  const params = [];
  for (const operand of canonicalSyntax.slice(space + 1).split(",")) {
    const token = operand.trim();
    // Case-sensitive: only the reserved lowercase tokens are slots; `A`/`B`/`BC`
    // in the canonical syntax are register operands.
    if (Object.prototype.hasOwnProperty.call(SLOT_TOKEN_PARAMS, token)) {
      params.push(...SLOT_TOKEN_PARAMS[token]);
    }
  }
  return params;
}

function byteTemplateKey(enc) {
  return (enc.encoding?.bytes ?? [])
    .map((byte) => (typeof byte.parameter === "string" ? `:${byte.parameter}` : byte.hex))
    .join(" ");
}

function validateEncoding(enc, errors, seenIds, seenKeys) {
  const id = enc.id;
  if (typeof id !== "string" || id.trim() === "") {
    errors.push("instruction id is required");
    return;
  }
  if (seenIds.has(id)) errors.push(`${id}: duplicate instruction id`);
  seenIds.add(id);

  if (enc.provenance !== "next-spec") {
    errors.push(`${id}.provenance: ${JSON.stringify(enc.provenance)}, expected "next-spec"`);
  }
  if (typeof enc.canonicalSyntax !== "string" || enc.canonicalSyntax.trim() === "") {
    errors.push(`${id}.canonicalSyntax is required`);
  }

  const bytes = enc.encoding?.bytes;
  if (!Array.isArray(bytes) || bytes.length === 0) {
    errors.push(`${id}.encoding.bytes must be a non-empty array`);
  } else {
    for (const [index, byte] of bytes.entries()) {
      const hasValue = Number.isInteger(byte?.value) && byte.value >= 0 && byte.value <= 255;
      const hasParameter = typeof byte?.parameter === "string" && byte.parameter.length > 0;
      if (hasValue === hasParameter) {
        errors.push(`${id}.encoding.bytes[${index}] must have exactly one byte value or parameter`);
      }
    }
    if (enc.encoding.lengthBytes !== bytes.length) {
      errors.push(`${id}.encoding.lengthBytes: ${enc.encoding.lengthBytes}, expected ${bytes.length}`);
    }
  }

  if (typeof enc.canonicalSyntax === "string") {
    const expected = syntaxSlotParams(enc.canonicalSyntax).slice().sort().join("|");
    const actual = (bytes ?? [])
      .filter((byte) => typeof byte?.parameter === "string" && byte.parameter.length > 0)
      .map((byte) => byte.parameter)
      .slice()
      .sort()
      .join("|");
    if (expected !== actual) {
      errors.push(
        `${id}.encoding: canonical-syntax slot tokens [${expected}] do not match byte ` +
          `parameters [${actual}] (reserved tokens n/m/nn are case-sensitive)`,
      );
    }
  }

  const timing = enc.timing;
  const positive = (v) => Number.isInteger(v) && v > 0;
  if (!timing) {
    errors.push(`${id}.timing is required`);
  } else if (timing.conditionTrue || timing.conditionFalse) {
    for (const branch of ["conditionTrue", "conditionFalse"]) {
      const value = timing[branch];
      if (!value) errors.push(`${id}.timing.${branch} is required`);
      else {
        if (!positive(value.tStates)) errors.push(`${id}.timing.${branch}.tStates must be positive`);
        if (!positive(value.machineCycles)) {
          errors.push(`${id}.timing.${branch}.machineCycles must be positive`);
        }
      }
    }
  } else {
    if (!positive(timing.tStates)) errors.push(`${id}.timing.tStates must be positive`);
    if (!positive(timing.machineCycles)) errors.push(`${id}.timing.machineCycles must be positive`);
  }

  const affected = enc.flags?.affected;
  const unchanged = enc.flags?.unchanged;
  if (!Array.isArray(affected) || !Array.isArray(unchanged)) {
    errors.push(`${id}.flags must carry affected and unchanged arrays`);
  } else {
    for (const flag of [...affected, ...unchanged]) {
      if (!FLAG_SET.has(flag)) errors.push(`${id}.flags has unknown flag ${JSON.stringify(flag)}`);
    }
    for (const flag of affected) {
      if (unchanged.includes(flag)) errors.push(`${id}.flags: ${flag} is both affected and unchanged`);
    }
    if (new Set([...affected, ...unchanged]).size !== FULL_FLAGS.length) {
      errors.push(`${id}.flags must partition all 8 condition bits across affected and unchanged`);
    }
  }

  if (!Array.isArray(enc.conformance) || enc.conformance.length === 0) {
    errors.push(`${id}.conformance must be a non-empty array`);
  }

  const key = byteTemplateKey(enc);
  if (key !== "") {
    const owner = seenKeys.get(key);
    if (owner) {
      errors.push(`Z80N-DECODE-UNIQUE: byte template [${key}] maps to both ${owner} and ${id}`);
    } else {
      seenKeys.set(key, id);
    }
  }
}

export function validateZ80NTable(table) {
  const errors = [];
  if (table?.schemaVersion !== 1) {
    errors.push(`schemaVersion: ${JSON.stringify(table?.schemaVersion)}, expected 1`);
  }
  if (!table?.sources?.["next-spec"]) {
    errors.push("sources.next-spec is required");
  }
  if (!Array.isArray(table?.instructions) || table.instructions.length === 0) {
    errors.push("instructions must be a non-empty array");
  }
  const seenIds = new Set();
  const seenKeys = new Map();
  for (const enc of table?.instructions ?? []) {
    validateEncoding(enc, errors, seenIds, seenKeys);
  }
  return errors;
}

export async function loadZ80NTable(file = defaultTablePath) {
  const raw = await readFile(file, "utf8");
  let parsed;
  try {
    parsed = yaml.load(raw);
  } catch (error) {
    throw new Error(`${file}: z80n-opcodes.yaml must be valid YAML: ${error.message}`);
  }
  return normalizeTable(parsed);
}

export async function runZ80NOpcodeCheck({ file = defaultTablePath, quiet = false } = {}) {
  const table = await loadZ80NTable(file);
  const errors = validateZ80NTable(table);
  if (errors.length > 0) {
    if (!quiet) {
      console.error(`Z80N opcodes: ${errors.length} domain error(s)`);
      for (const error of errors) console.error(`- ${error}`);
    }
    return { ok: false, errors };
  }
  if (!quiet) {
    console.log(`Z80N opcodes: ${table.instructions.length} instruction row(s) checked.`);
  }
  return { ok: true, errors: [] };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log("Usage: node dna/conformance/domain/z80n-opcodes-check.mjs [--file <path>] [--quiet]");
    return;
  }
  const result = await runZ80NOpcodeCheck(options);
  if (!result.ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
