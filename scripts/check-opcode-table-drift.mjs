#!/usr/bin/env node
// Drift gate for the generated Z80 opcode table (ADR-0025 / W12 Phase C1, D2).
// Regenerates the projection of dna/domain/z80-opcodes.yaml in memory and compares
// it byte-for-byte against the committed packages/asm/src/generated/z80-opcodes-table.ts.
// Fails red if they disagree so the committed table cannot drift from the DNA — the
// same anti-rot device as check-emulator-env-template.mjs.
//
//   node scripts/check-opcode-table-drift.mjs        (run by `pnpm check:drift`)
//
// Fix on failure: `node scripts/gen-opcode-table.mjs` and commit the regenerated file.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  GENERATED_PATH,
  GENERATED_Z80N_PATH,
  generateOpcodeTableSource,
  generateZ80NOpcodeTableSource,
} from "./gen-opcode-table.mjs";

const thisDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(thisDir, "..");

function normalizeEol(text) {
  return text.replace(/\r\n/g, "\n");
}

/**
 * Compares `generatedPath` (default: the committed table) with a fresh generation.
 * The path parameter lets the self-test run the real comparison against tampered copies.
 */
export async function checkOpcodeTableDrift(generatedPath = GENERATED_PATH) {
  const expected = await generateOpcodeTableSource();
  const shown = path.relative(repoRoot, generatedPath);
  let actual;
  try {
    actual = await readFile(generatedPath, "utf8");
  } catch {
    return {
      ok: false,
      reason: `missing generated table: ${shown} (run: node scripts/gen-opcode-table.mjs)`,
    };
  }
  if (normalizeEol(actual) !== normalizeEol(expected)) {
    return {
      ok: false,
      reason:
        `${shown} is stale (drifts from dna/domain/z80-opcodes.yaml). ` +
        "Fix: node scripts/gen-opcode-table.mjs && commit the regenerated file.",
    };
  }
  return { ok: true };
}

export async function checkZ80NOpcodeTableDrift(generatedPath = GENERATED_Z80N_PATH) {
  const expected = await generateZ80NOpcodeTableSource();
  const shown = path.relative(repoRoot, generatedPath);
  let actual;
  try {
    actual = await readFile(generatedPath, "utf8");
  } catch {
    return {
      ok: false,
      reason: `missing generated table: ${shown} (run: node scripts/gen-opcode-table.mjs)`,
    };
  }
  if (normalizeEol(actual) !== normalizeEol(expected)) {
    return {
      ok: false,
      reason:
        `${shown} is stale (drifts from dna/domain/z80n-opcodes.yaml). ` +
        "Fix: node scripts/gen-opcode-table.mjs && commit the regenerated file.",
    };
  }
  return { ok: true };
}

async function main() {
  for (const [result, source] of [
    [await checkOpcodeTableDrift(), "z80-opcodes.yaml"],
    [await checkZ80NOpcodeTableDrift(), "z80n-opcodes.yaml"],
  ]) {
    if (!result.ok) {
      console.error(`opcode-table drift: ${result.reason}`);
      process.exitCode = 1;
      return;
    }
    console.warn(`opcode-table drift: generated table is in sync with ${source}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
