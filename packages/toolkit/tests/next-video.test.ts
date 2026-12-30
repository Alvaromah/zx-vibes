import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createNextMachine,
  paletteEntry,
  paletteFrom8,
  paletteRgb9,
  writeNex,
  type NextMachine,
} from '@zx-vibes/machine';
import {
  captureScreenshot,
  decodePng,
} from '../src/observe/screenshot.js';
import {
  readScreenImage,
  renderMachineScreen,
  summarizeScreen,
} from '../src/observe/screen.js';
import { loadMachineFromSource } from '../src/runtime/machine-source.js';
import { bootFreshMachine } from '../src/runtime/session.js';
import { bootPreviewProgram } from '../src/preview/player-boot.js';
import { loadRom } from '../src/runtime/rom.js';
import { deserializeZxState, serializeZxState } from '../src/state/zxstate.js';
import { emptyDebugStore } from '../src/state/debug-store.js';

const temps: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'zx-next-video-'));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function nextMachine(): NextMachine {
  return createNextMachine() as NextMachine;
}

function pixelAt(image: { width: number; data: Uint8Array }, x: number, y: number): number[] {
  const offset = (y * image.width + x) * 4;
  return Array.from(image.data.slice(offset, offset + 4));
}

describe('Next video rendering in the toolkit (ADR-0035)', () => {
  it('boots the direct-boot Next profile with nexload video defaults and palettes', () => {
    const machine = bootFreshMachine('zxnext') as unknown as NextMachine;
    expect(machine.nextRegs[0x12]).toBe(9);
    expect(machine.nextRegs[0x13]).toBe(12);
    expect(machine.nextRegs[0x15]).toBe(1);
    expect(machine.nextRegs[0x43]).toBe(0x20);
    expect(machine.nextRegs[0x4a]).toBe(0);
    expect(paletteEntry(machine.video, machine.nextRegs, 'ula', 0x0b)).toBe(0x1cf);
    expect(paletteEntry(machine.video, machine.nextRegs, 'layer2', 0x23)).toBe(0x47);
  });

  it('renders ULA standard pixels through the Next palette', () => {
    const machine = nextMachine();
    const bank5 = machine.bankBytes(5);
    bank5[0] = 0x80; // pixel (0,0) on
    bank5[0x1800] = 0x5a; // bright ink 2 / bright paper 3
    bank5[0x1801] = 0x08; // paper 1 / ink 0 for cell (1,0)
    const image = renderMachineScreen(machine as never, 0);
    expect(pixelAt(image, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(image, 1, 0)).toEqual([255, 36, 255, 255]);
    expect(pixelAt(image, 8, 0)).toEqual([0, 0, 182, 255]);
  });

  it('renders Layer 2 over the ULA and honours priority/mixing', () => {
    const machine = nextMachine();
    machine.bankBytes(9)[0] = 0x05;
    machine.writeNextReg(0x12, 9);
    machine.writeNextReg(0x69, 0x80);
    machine.writeNextReg(0x43, 0x10);
    machine.writeNextReg(0x40, 5);
    machine.writeNextReg(0x44, 0xa0);
    machine.writeNextReg(0x44, 0x00); // L2 colour 0x140
    machine.writeNextReg(0x43, 0x00);
    machine.writeNextReg(0x40, 0x10);
    machine.writeNextReg(0x44, 0x60);
    machine.writeNextReg(0x44, 0x00); // ULA paper 0 colour 0x0c0

    expect(pixelAt(renderMachineScreen(machine as never, 0), 0, 0)).toEqual([182, 0, 0, 255]);
    machine.writeNextReg(0x15, 0x14); // ULA above Layer 2
    expect(pixelAt(renderMachineScreen(machine as never, 0), 0, 0)).toEqual([109, 0, 0, 255]);
    machine.writeNextReg(0x15, 0x18); // add blend
    expect(pixelAt(renderMachineScreen(machine as never, 0), 0, 0)).toEqual([255, 0, 0, 255]);
  });

  it('reads the ULA image from bank 5 or the shadow bank 7 for OCR', () => {
    const machine = nextMachine();
    machine.bankBytes(5)[0] = 0x80;
    machine.bankBytes(5)[0x1800] = 0x38;
    machine.bankBytes(7)[0] = 0x00;
    machine.bankBytes(7)[0x1800] = 0x08;
    expect(readScreenImage(machine as never)[0]).toBe(0x80);
    machine.writeNextReg(0x69, 0x40);
    expect(readScreenImage(machine as never)[0]).toBe(0x00);
    expect(readScreenImage(machine as never)[0x1800]).toBe(0x08);
  });

  it('hashes and diffs the Next compositor (Layer 2 changes are visible)', () => {
    const machine = nextMachine();
    const before = summarizeScreen(machine as never, 0);
    machine.writeNextReg(0x69, 0x80);
    machine.bankBytes(9)[0] = 0x05;
    const after = summarizeScreen(machine as never, 0);
    expect(after.hash).not.toBe(before.hash);
  });

  it('captures Next screenshots and uses the Next border palette', () => {
    const dir = tempDir();
    const machine = nextMachine();
    machine.writeNextReg(0x43, 0x00);
    machine.writeNextReg(0x40, 0x12); // border 2 -> paper index 18
    machine.writeNextReg(0x41, 0xe0); // red border
    machine.bankBytes(5)[0] = 0x80;
    machine.bankBytes(5)[0x1800] = 0x00; // black ink on black paper

    const plain = join(dir, 'plain.png');
    captureScreenshot(machine as never, plain);
    const plainImage = decodePng(plain)!;
    expect(plainImage.width).toBe(256);
    expect(plainImage.height).toBe(192);
    expect(pixelAt(plainImage, 0, 0)).toEqual([0, 0, 0, 255]);

    const bordered = join(dir, 'border.png');
    captureScreenshot(machine as never, bordered, 1, { carryIn: 2, log: [] });
    const borderImage = decodePng(bordered)!;
    expect(borderImage.width).toBe(320);
    expect(borderImage.height).toBe(240);
    const expectedBorder = paletteRgb9(paletteFrom8(0xe0)).map((v) => v); // entry 18 overwritten to 0xe0
    expect(pixelAt(borderImage, 0, 0)).toEqual([...expectedBorder, 255]);
  });

  it('applies nexload video defaults when loading a .nex without preserveNextRegs', () => {
    const dir = tempDir();
    const file = join(dir, 'program.nex');
    writeFileSync(
      file,
      writeNex({ banks: [{ bank: 2, data: [0x76] }], pc: 0x8000, border: 3 }),
    );
    const loaded = loadMachineFromSource({ nex: file, cwd: dir, machine: 'zxnext' });
    const loadedNext = loaded.machine as unknown as NextMachine;
    expect(loaded.border).toBe(3);
    expect(loadedNext.nextRegs[0x12]).toBe(9);
    expect(loadedNext.nextRegs[0x4a]).toBe(0);
    expect(loadedNext.border).toBe(3);
  });

  it('round-trips palette RAM and clip windows in .zxstate v2', () => {
    const machine = nextMachine();
    machine.writeNextReg(0x43, 0x10);
    machine.writeNextReg(0x40, 5);
    machine.writeNextReg(0x44, 0xa0);
    machine.writeNextReg(0x44, 0x80);
    machine.writeNextReg(0x1c, 0x01);
    machine.writeNextReg(0x18, 4);
    machine.writeNextReg(0x18, 7);
    machine.writeNextReg(0x18, 2);
    machine.writeNextReg(0x18, 5);
    const text = serializeZxState({ machine: machine as never, border: 0, debug: emptyDebugStore() });
    const back = deserializeZxState(text);
    const restored = back.machine as unknown as NextMachine;
    expect(paletteEntry(restored.video, restored.nextRegs, 'layer2', 5)).toBe(0x340);
    expect(restored.video.clips[0]).toMatchObject({ x1: 4, x2: 7, y1: 2, y2: 5, index: 0 });
  });

  it('boots preview programs with Next defaults and the .nex border', () => {
    const blank = bootPreviewProgram('blank', new Uint8Array(), 0, loadRom(), 'zxnext');
    expect(blank.border).toBe(0);
    const nexBytes = writeNex({ banks: [{ bank: 2, data: [0x76] }], pc: 0x8000, border: 5 });
    const booted = bootPreviewProgram('nex', nexBytes, 0, loadRom(), 'zxnext');
    expect(booted.border).toBe(5);
    expect((booted.machine as unknown as NextMachine).border).toBe(5);
  });
});
