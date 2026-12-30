import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createNextMachine,
  readNex,
  writeNex,
  type NextMachine,
} from '@zx-vibes/machine';
import { normalizeMachine, resolveConfig } from '../src/config/config.js';
import { runBuild } from '../src/build/build.js';
import { loadMachineFromSource } from '../src/runtime/machine-source.js';
import { runProgram } from '../src/runtime/run.js';
import { bootFreshMachine } from '../src/runtime/session.js';
import { emptyDebugStore } from '../src/state/debug-store.js';
import { resolvePreviewProgram } from '../src/preview/program.js';
import { runStateExportNex, runStateExportZ80, runStateReset } from '../src/state/state-command.js';
import { deserializeZxState, serializeZxState, ZXSTATE_VERSION_NEXT } from '../src/state/zxstate.js';
import { CliError } from '../src/output/envelope.js';

const temps: string[] = [];
function tempProject(config: Record<string, unknown> | null, sources: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'zx-next-test-'));
  temps.push(dir);
  if (config !== null) writeFileSync(join(dir, 'zx.config.json'), JSON.stringify(config));
  for (const [path, content] of Object.entries(sources)) {
    const full = join(dir, path);
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, content);
  }
  return dir;
}

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function nextMachine(): NextMachine {
  return createNextMachine() as NextMachine;
}

describe('machine profile config (CFG-PROD-FIELD-MACHINE-001)', () => {
  it('resolves flag > env > config > default and accepts the next alias', () => {
    const dir = tempProject({ machine: 'next' }, {});
    expect(resolveConfig({ cwd: dir }).machine).toBe('zxnext');
    expect(resolveConfig({ cwd: dir, env: { ZXS_MACHINE: '48k' } }).machine).toBe('48k');
    expect(
      resolveConfig({ cwd: dir, env: { ZXS_MACHINE: '48k' }, flags: { machine: 'zxnext' } }).machine,
    ).toBe('zxnext');
    expect(resolveConfig({ cwd: tempProject({}, {}) }).machine).toBe('48k');
    expect(normalizeMachine('NEXT')).toBe('zxnext');
    expect(() => normalizeMachine('spectrum128')).toThrow(CliError);
  });
});

describe('Next build/profile outputs', () => {
  it('build --nex emits a V1.2 image containing the Z80N program', () => {
    const dir = tempProject(
      { entry: 'src/main.asm', machine: 'zxnext', org: '0x8000' },
      { 'src/main.asm': '    ORG 0x8000\n    nextreg 0x07,1\n    jr $\n' },
    );
    const report = runBuild({ cwd: dir, formats: { nex: true } });
    expect(report.ok).toBe(true);
    const nexPath = resolve(dir, 'build/main.nex');
    const image = readNex(new Uint8Array(readFileSync(nexPath)));
    expect(image.header.version).toBe('V1.2');
    expect(image.header.pc).toBe(0x8000);
    expect(image.banks.map((bank) => bank.bank)).toEqual([2]);
    expect(Array.from(image.banks[0]!.data.subarray(0, 5))).toEqual([0xed, 0x91, 0x07, 0x01, 0x18]);
  });

  it('refuses profile-mismatched formats loudly', () => {
    const dir = tempProject(
      { entry: 'src/main.asm', org: '0x8000' },
      { 'src/main.asm': '    ORG 0x8000\n    jr $\n' },
    );
    expect(() => runBuild({ cwd: dir, formats: { nex: true } })).toThrow(/requires the zxnext machine profile/);
    const nextDir = tempProject(
      { entry: 'src/main.asm', machine: 'zxnext', org: '0x8000' },
      { 'src/main.asm': '    ORG 0x8000\n    jr $\n' },
    );
    expect(() => runBuild({ cwd: nextDir, formats: { tap: true } })).toThrow(/48K output formats/);
  });
});

describe('Next .nex loading and runtime', () => {
  it('loads and runs a .nex program with MMU, turbo and Z80N', () => {
    const dir = tempProject({}, {});
    const code = new Uint8Array(0x4000);
    // nextreg 0x07,3 (28 MHz); nextreg 0x55,8 (map page 8 at 0xA000); ld a,5A; ld (A000),a; jr $
    code.set([0xed, 0x91, 0x07, 0x03, 0xed, 0x91, 0x55, 0x08, 0x3e, 0x5a, 0x32, 0x00, 0xa0, 0x18, 0xfe], 0);
    const nex = writeNex({ banks: [{ bank: 2, data: code }], pc: 0x8000, border: 3 });
    writeFileSync(join(dir, 'game.nex'), nex);
    const loaded = loadMachineFromSource({
      cwd: dir,
      stage: 'run',
      nex: 'game.nex',
      machine: 'zxnext',
    });
    expect(loaded.boot.source).toBe('nex');
    expect(loaded.border).toBe(3);
    const result = runProgram(loaded.machine, loaded.ramFloor, { frames: 1, detectHangs: true });
    expect(result.status).toBe('ok');
    expect(result.frameBudget.frameTStates).toBe(69888 * 8);
    expect(result.machine.memory[0xa000]).toBe(0x5a);
    const ranNext = result.machine as unknown as NextMachine;
    expect(ranNext.readPage(8, 0)).toBe(0x5a);
  });

  it('rejects a .nex under machine 48k and a 48K source under zxnext', () => {
    const dir = tempProject({}, { 'a.nex': 'x', 'a.z80': 'x' });
    expect(() =>
      loadMachineFromSource({ cwd: dir, stage: 'run', nex: 'a.nex', machine: '48k' }),
    ).toThrow(/requires|target the ZX Spectrum Next/);
    expect(() =>
      loadMachineFromSource({ cwd: dir, stage: 'run', z80: 'a.z80', machine: 'zxnext' }),
    ).toThrow(/48K image format/);
  });

  it('reports a Next HALT with interrupts disabled as a di-halt hang', () => {
    const dir = tempProject({}, {});
    const code = new Uint8Array([0x76]);
    writeFileSync(join(dir, 'h.nex'), writeNex({ banks: [{ bank: 2, data: code }], pc: 0x8000 }));
    const loaded = loadMachineFromSource({ cwd: dir, stage: 'run', nex: 'h.nex', machine: 'zxnext' });
    const result = runProgram(loaded.machine, loaded.ramFloor, { frames: 1, detectHangs: true });
    expect(result.status).toBe('hang');
    expect(result.hang?.kind).toBe('di-halt');
  });
});

describe('Next .zxstate v2 sessions', () => {
  it('round-trips NextRegs, sparse RAM pages, registers and clock', () => {
    const machine = nextMachine();
    machine.writeNextReg(0x07, 2);
    machine.writePage(8, Uint8Array.of(0x11, 0x22));
    machine.registers.pc = 0x8123;
    machine.registers.sp = 0x9abc;
    const text = serializeZxState({ machine, border: 2, debug: emptyDebugStore() });
    const parsed = JSON.parse(text) as { version: number; machine: { profile: string; ramPages: { page: number }[] } };
    expect(parsed.version).toBe(ZXSTATE_VERSION_NEXT);
    expect(parsed.machine.profile).toBe('zxnext');
    expect(parsed.machine.ramPages.map((entry) => entry.page)).toEqual([8]);
    const back = deserializeZxState(text);
    const next = back.machine as NextMachine;
    expect(back.machine.profile).toBe('zxnext');
    expect(back.border).toBe(2);
    expect(next.registers.pc).toBe(0x8123);
    expect(next.registers.sp).toBe(0x9abc);
    expect(next.nextRegs[0x07]).toBe(2);
    expect(next.frameTStates).toBe(69888 * 4);
    expect(next.readPage(8, 0)).toBe(0x11);
    expect(next.readPage(8, 1)).toBe(0x22);
    expect(next.readPage(4, 0)).toBe(0);
  });

  it('state reset and export --nex work on a Next project, and --z80 fails loud', () => {
    const dir = tempProject(
      { entry: 'src/main.asm', machine: 'zxnext', org: '0x8000' },
      { 'src/main.asm': '    ORG 0x8000\n    ld a,1\n    jr $\n' },
    );
    const reset = runStateReset({ cwd: dir, state: '.zxs/state.zxstate' });
    expect(reset.ok).toBe(true);
    const exported = runStateExportNex('out.nex', { cwd: dir, state: '.zxs/state.zxstate' });
    expect(exported.bytes).toBeGreaterThan(512);
    const image = readNex(new Uint8Array(readFileSync(join(dir, 'out.nex'))));
    expect(image.header.pc).toBe(0x8000);
    expect(image.banks.map((bank) => bank.bank)).toEqual([2]);
    expect(() => runStateExportZ80('out.z80', { cwd: dir, state: '.zxs/state.zxstate' })).toThrow(
      /zxnext session/,
    );
  });

  it('keeps 48K sessions on the v1 envelope', () => {
    const machine = bootFreshMachine();
    const text = serializeZxState({ machine, border: 7, debug: emptyDebugStore() });
    expect((JSON.parse(text) as { version: number }).version).toBe(1);
  });
});

describe('preview profile resolution', () => {
  it('resolves .nex and zxnext projects to the Next profile', () => {
    const dir = tempProject(
      { entry: 'src/main.asm', machine: 'zxnext', org: '0x8000' },
      { 'src/main.asm': '    ORG 0x8000\n    jr $\n' },
    );
    const project = resolvePreviewProgram({ cwd: dir });
    expect(project.kind).toBe('bin');
    expect(project.profile).toBe('zxnext');
    writeFileSync(
      join(dir, 'game.nex'),
      writeNex({ banks: [{ bank: 2, data: Uint8Array.of(0x18, 0xfe) }], pc: 0x8000 }),
    );
    const file = resolvePreviewProgram({ cwd: dir, file: 'game.nex' });
    expect(file.kind).toBe('nex');
    expect(file.profile).toBe('zxnext');
  });
});
