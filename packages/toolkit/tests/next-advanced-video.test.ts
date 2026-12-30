import { describe, expect, it } from 'vitest';
import {
  createNextMachine,
  nextBorderRgb,
  paletteRgb9,
  paletteFrom8,
  sampleSpritesPixel,
  type NextMachine,
} from '@zx-vibes/machine';
import {
  renderMachineScreen,
  summarizeScreen,
} from '../src/observe/screen.js';
import { loadBytesMachine } from '../src/runtime/session.js';
import { runProgram } from '../src/runtime/run.js';
import { stepFrame } from '../src/preview/frame-step.js';
import { deserializeZxState, serializeZxState } from '../src/state/zxstate.js';
import { emptyDebugStore } from '../src/state/debug-store.js';

function nextMachine(): NextMachine {
  return createNextMachine() as NextMachine;
}

function pixelAt(image: { width: number; data: Uint8Array }, x: number, y: number): number[] {
  const offset = (y * image.width + x) * 4;
  return Array.from(image.data.slice(offset, offset + 4));
}

function loopMachine(): NextMachine {
  const machine = loadBytesMachine(
    Uint8Array.from([0x18, 0xfe]),
    0x8000,
    'zxnext',
  ) as unknown as NextMachine;
  return machine;
}

function uploadCopperRound(machine: NextMachine, bytes: number[]): void {
  for (const byte of bytes) machine.writeNextReg(0x60, byte);
}

describe('Next advanced video M4 in the toolkit (ADR-0036)', () => {
  it('renders sprites and tilemap through renderMachineScreen and changes the screen hash', () => {
    const machine = nextMachine();
    const before = summarizeScreen(machine as never, 0);
    machine.video.sprites.patterns.fill(0xe3);
    machine.video.sprites.patterns[0] = 0x01;
    machine.writeNextReg(0x34, 0);
    machine.writeNextReg(0x35, 0x20);
    machine.writeNextReg(0x36, 0x20);
    machine.writeNextReg(0x37, 0);
    machine.writeNextReg(0x38, 0x80);
    machine.writeNextReg(0x15, 0x01);
    machine.writeNextReg(0x43, 0x20);
    machine.writeNextReg(0x40, 0x01);
    machine.writeNextReg(0x41, 0xe0);
    const screen = renderMachineScreen(machine as never, 0);
    expect(pixelAt(screen, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(summarizeScreen(machine as never, 0).hash).not.toBe(before.hash);
    // Tilemap on top of the sprite (USL with tile above ULA).
    machine.bankBytes(5).set([0, 0], 0x2000);
    machine.bankBytes(5).set([0x10, 0], 0x3000);
    machine.writeNextReg(0x4c, 0);
    machine.writeNextReg(0x43, 0x30);
    machine.writeNextReg(0x40, 1);
    machine.writeNextReg(0x41, 0x60);
    machine.writeNextReg(0x6e, 0x20);
    machine.writeNextReg(0x6f, 0x30);
    machine.writeNextReg(0x6b, 0x80);
    machine.writeNextReg(0x15, 0x11); // USL, tile above ULA
    expect(pixelAt(renderMachineScreen(machine as never, 0), 0, 0)).toEqual([109, 0, 0, 255]);
  });

  it('renders per-line copper raster splits after runProgram and preview stepFrame', () => {
    const machine = loopMachine();
    machine.writeNextReg(0x68, 0x80); // disable ULA: fallback visible
    machine.writeNextReg(0x4a, 0xe3); // initial fallback magenta
    uploadCopperRound(machine, [
      0x80, 0x64, // WAIT line 100, h 0
      0x4a, 0x0c, // MOVE fallback 0x0C (green)
      0xff, 0xff, // HALT
    ]);
    machine.writeNextReg(0x62, 0xc0); // mode 3 from start
    const result = runProgram(machine, 0x8000, { frames: 1, detectHangs: false });
    expect(result.framesRun).toBe(1);
    const screen = renderMachineScreen(result.machine, 0);
    expect(pixelAt(screen, 0, 0)).toEqual([255, 0, 255, 255]);
    expect(pixelAt(screen, 0, 99)).toEqual([255, 0, 255, 255]);
    expect(pixelAt(screen, 0, 100)).toEqual([0, 109, 0, 255]);
    expect(pixelAt(screen, 0, 191)).toEqual([0, 109, 0, 255]);
    // The preview frame stepper advances the same video timeline/snapshots.
    const preview = loopMachine();
    preview.writeNextReg(0x68, 0x80);
    preview.writeNextReg(0x4a, 0xe3);
    uploadCopperRound(preview, [0x80, 0x64, 0x4a, 0x0c, 0xff, 0xff]);
    preview.writeNextReg(0x62, 0xc0);
    stepFrame(preview as never);
    const previewScreen = renderMachineScreen(preview as never, 0);
    expect(pixelAt(previewScreen, 0, 100)).toEqual([0, 109, 0, 255]);
    expect(pixelAt(previewScreen, 0, 99)).toEqual([255, 0, 255, 255]);
  });

  it('accepts a raster line interrupt through the toolkit run loop', () => {
    const machine = loadBytesMachine(
      Uint8Array.from([0xfb, 0x00, 0x18, 0xfc]), // EI; NOP; JR 0x8000
      0x8000,
      'zxnext',
    ) as unknown as NextMachine;
    // Map RAM pages 0/1 into slots 0/1 so the IM1 vector 0x0038 is writable.
    machine.writeNextReg(0x50, 0);
    machine.writeNextReg(0x51, 1);
    // ISR: LD A,(0x9000); INC A; LD (0x9000),A; EI; RET
    machine.memory.set([0x3a, 0x00, 0x90, 0x3c, 0x32, 0x00, 0x90, 0xfb, 0xc9], 0x0038);
    machine.memory[0x9000] = 0;
    machine.writeNextReg(0x22, 0x06); // frame interrupt off, line interrupt on
    machine.writeNextReg(0x23, 100);
    runProgram(machine as never, 0x8000, { frames: 1, detectHangs: false });
    expect(machine.memory[0x9000]).toBe(1);
  });

  it('round-trips M4 sprite, copper, paging and raster fields in .zxstate v2', () => {
    const machine = nextMachine();
    machine.video.sprites.patterns[0] = 0x5a;
    machine.video.sprites.attributes[3] = 0x80;
    machine.writeNextReg(0x60, 0x4a);
    machine.writeNextReg(0x60, 0x0c);
    machine.writeNextReg(0x62, 0x40); // start copper mode1
    machine.writeNextReg(0x64, 0x20);
    machine.writeNextReg(0x69, 0x21);
    machine.advanceVideo(224);
    const text = serializeZxState({
      machine: machine as never,
      border: 0,
      debug: emptyDebugStore(),
    });
    const restored = deserializeZxState(text).machine as unknown as NextMachine;
    expect(restored.video.sprites.patterns[0]).toBe(0x5a);
    expect(restored.video.sprites.attributes[3]).toBe(0x80);
    expect(restored.video.copper.memory[0]).toBe(0x4a);
    expect(restored.video.copper.memory[1]).toBe(0x0c);
    expect(restored.video.lineOffsetPending).toBe(0x20);
    expect(restored.video.videoDots).toBeCloseTo(machine.video.videoDots, 6);
    expect(restored.l2Offset).toBe(machine.l2Offset);
  });

  it('keeps Next border palette lookup and sprite sampling available to the toolkit', () => {
    const machine = nextMachine();
    machine.writeNextReg(0x43, 0x00);
    machine.writeNextReg(0x40, 0x10);
    machine.writeNextReg(0x41, 0xe0);
    expect(nextBorderRgb(machine)).toEqual(paletteRgb9(paletteFrom8(0xe0)));
    machine.video.sprites.patterns.fill(0xe3);
    machine.video.sprites.patterns[0] = 0x01;
    machine.writeNextReg(0x34, 0);
    machine.writeNextReg(0x35, 0x20);
    machine.writeNextReg(0x36, 0x20);
    machine.writeNextReg(0x37, 0);
    machine.writeNextReg(0x38, 0x80);
    machine.writeNextReg(0x15, 0x01);
    expect(sampleSpritesPixel(machine as never, 32, 32)).toEqual({ colour: 0x003, index: 1 });
  });
});
