import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  writeAyAddressPort,
  writeAyDataPort,
  writeBeeperBits,
  writeDacPort,
  writeDmaPort,
  beginAudioCapture,
  createNextMachine,
  nextAudioLevels,
  renderNextAudioCapturePcm,
  type NextMachine,
} from '@zx-vibes/machine';
import { runCli } from '../src/cli.js';
import { ExitCode } from '../src/output/envelope.js';
import { DEFAULT_SAMPLE_RATE, encodeStereoWav } from '../src/runtime/wav.js';
import { deserializeZxState, serializeZxState } from '../src/state/zxstate.js';
import { emptyDebugStore } from '../src/state/debug-store.js';

const temps: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'zx-next-audio-'));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function writeNextAy(machine: NextMachine, reg: number, value: number): void {
  writeAyAddressPort(machine, reg);
  writeAyDataPort(machine, value);
}

function nextMachine(): NextMachine {
  return createNextMachine() as NextMachine;
}

function captureStreams(): { streams: { out: (text: string) => void; err: (text: string) => void }; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return { out, err, streams: { out: (text) => out.push(text), err: (text) => err.push(text) } };
}

describe('Next audio M5 (ADR-0037)', () => {
  it('mixes AY tone A, DAC channels and beeper/MIC on the 13-bit baseline', () => {
    const machine = nextMachine();
    const silent = nextAudioLevels(machine);
    expect(silent).toMatchObject({
      left: 1536,
      right: 1536,
      ear: 0,
      mic: 0,
      ay: { left: 0, right: 0 },
      dac: { left: 1024, right: 1024 },
      pi: 512,
    });
    writeNextAy(machine, 0x08, 0x0f);
    writeNextAy(machine, 0x00, 100);
    writeNextAy(machine, 0x01, 0);
    writeNextAy(machine, 0x07, 0xfe); // tone A enabled
    machine.advanceVideo(448);
    expect(nextAudioLevels(machine)).toMatchObject({
      left: 1791,
      right: 1536,
      ay: { left: 255, right: 0 },
    });
    machine.writeNextReg(0x08, 0x18); // DACs on
    writeDacPort(machine, 0x00df, 0x00); // SpecDrum A+D = 0
    writeBeeperBits(machine, 0x18); // EAR + MIC
    const mixed = nextAudioLevels(machine);
    expect(mixed.ear).toBe(512);
    expect(mixed.mic).toBe(128);
    // AY left 255 + DAC left (0+128)*4=512 + EAR 512 + MIC 128 + Pi 512 = 1919.
    expect(mixed.left).toBe(1919);
    // Right AY 0 + DAC right (128+0)*4=512 + EAR 512 + MIC 128 + Pi 512 = 1664.
    expect(mixed.right).toBe(1664);
  });

  it('selects TurboSound chips/pan and honors per-chip mono from NextReg 0x09', () => {
    const machine = nextMachine();
    machine.writeNextReg(0x08, 0x12); // TurboSound enabled
    machine.writeNextReg(0x09, 0x20); // PSG0 mono
    writeAyAddressPort(machine, 0xff); // PSG0 both sides
    writeNextAy(machine, 0x07, 0xff); // all channels forced on
    writeNextAy(machine, 0x08, 0x0f); // A=15
    writeNextAy(machine, 0x09, 0x00); // B=0
    writeNextAy(machine, 0x0a, 0x0f); // C=15
    expect(nextAudioLevels(machine).ay).toEqual({ left: 510, right: 510 });
    machine.writeNextReg(0x09, 0x00);
    expect(nextAudioLevels(machine).ay).toEqual({ left: 255, right: 255 });
    writeAyAddressPort(machine, 0xdf); // PSG0 left pan only
    expect(machine.audio.ay.pans).toEqual([2, 3, 3]);
    expect(nextAudioLevels(machine).ay).toEqual({ left: 255, right: 0 });
    // TurboSound off freezes selection and only the selected chip is audible.
    writeAyAddressPort(machine, 0xfe); // PSG1
    writeNextAy(machine, 0x07, 0xff);
    writeNextAy(machine, 0x08, 0x0f);
    writeNextAy(machine, 0x0a, 0x0f);
    // PSG0 (left-only pan) + PSG1 (both sides) both audible while TurboSound is on.
    expect(nextAudioLevels(machine).ay).toEqual({ left: 510, right: 255 });
    machine.writeNextReg(0x08, 0x10);
    writeAyAddressPort(machine, 0xfd); // ignored while TurboSound off
    expect(machine.audio.ay.selected).toBe(2);
    expect(nextAudioLevels(machine).ay).toEqual({ left: 255, right: 255 });
  });

  it('captures deterministic stereo PCM from a timed DMA burst into the DACs', () => {
    const machine = nextMachine();
    machine.writeNextReg(0x08, 0x18);
    machine.memory.set([0x00, 0x40, 0x80, 0xc0], 0x8000);
    beginAudioCapture(machine);
    const port = (value: number): void => {
      writeDmaPort(machine, 0x6b, value);
    };
    port(0x83);
    port(0x7d);
    port(0x00);
    port(0x80);
    port(0x04);
    port(0x00);
    port(0x54);
    port(0x02);
    port(0x68);
    port(0x22);
    port(0x0a);
    port(0xcd);
    port(0xdf);
    port(0x00);
    port(0x82);
    port(0xcf);
    port(0x87);
    machine.advanceVideo(170);
    expect(machine.dma.active).toBe(false);
    expect(machine.dma.transferred).toBe(4);
    expect(Array.from(machine.audio.dac.channels)).toEqual([192, 128, 128, 192]);
    const pcm = renderNextAudioCapturePcm(machine, DEFAULT_SAMPLE_RATE);
    expect(pcm.length).toBe(4); // 2 stereo samples
    expect(Array.from(pcm)).toEqual([0, 0, -2048, -2048]);
  });

  it('encodes stereo 16-bit RIFF/WAVE with two channels', () => {
    const wav = encodeStereoWav(Int16Array.of(100, -100, 200, -200), 44100);
    expect(wav.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(wav.subarray(8, 12).toString('ascii')).toBe('WAVE');
    expect(wav.readUInt16LE(20)).toBe(1);
    expect(wav.readUInt16LE(22)).toBe(2); // stereo
    expect(wav.readUInt32LE(24)).toBe(44100);
    expect(wav.readUInt16LE(34)).toBe(16);
    expect(wav.readUInt32LE(40)).toBe(8);
    expect(wav.length).toBe(52);
    expect(wav.readInt16LE(44)).toBe(100);
    expect(wav.readInt16LE(46)).toBe(-100);
  });

  it('round-trips M5 audio and DMA state in .zxstate v2 and keeps old files readable', () => {
    const machine = nextMachine();
    machine.writeNextReg(0x08, 0x1a); // speaker + DACs + TurboSound
    writeAyAddressPort(machine, 0xde); // PSG1 left pan
    writeNextAy(machine, 0x07, 0xff);
    writeNextAy(machine, 0x08, 0x0f);
    writeDacPort(machine, 0x00df, 0x20);
    writeBeeperBits(machine, 0x18);
    writeDmaPort(machine, 0x6b, 0x83);
    writeDmaPort(machine, 0x6b, 0x7d);
    writeDmaPort(machine, 0x6b, 0x00);
    writeDmaPort(machine, 0x6b, 0x80);
    writeDmaPort(machine, 0x6b, 0x04);
    writeDmaPort(machine, 0x6b, 0x00);
    writeDmaPort(machine, 0x6b, 0x54);
    writeDmaPort(machine, 0x6b, 0x02);
    writeDmaPort(machine, 0x6b, 0x68);
    writeDmaPort(machine, 0x6b, 0x22);
    writeDmaPort(machine, 0x6b, 0x0a);
    writeDmaPort(machine, 0x6b, 0xcd);
    writeDmaPort(machine, 0x6b, 0xdf);
    writeDmaPort(machine, 0x6b, 0x00);
    writeDmaPort(machine, 0x6b, 0x82);
    writeDmaPort(machine, 0x6b, 0xcf);
    writeDmaPort(machine, 0x6b, 0x87);
    const text = serializeZxState({ machine, border: 1, debug: emptyDebugStore() });
    const parsed = JSON.parse(text) as { machine?: Record<string, unknown> };
    expect(parsed.machine?.audio).toBeDefined();
    expect(parsed.machine?.dma).toBeDefined();
    const back = deserializeZxState(text).machine as NextMachine;
    expect(back.audio.ay.selected).toBe(2);
    expect(back.audio.ay.pans).toEqual([3, 2, 3]);
    expect(back.audio.ay.chips[1]!.regs[8]).toBe(0x0f);
    expect(back.audio.beepBits).toBe(0x18);
    expect(Array.from(back.audio.dac.channels)).toEqual([0x20, 0x80, 0x80, 0x20]);
    expect(back.dma.prescaler).toBe(10);
    expect(back.dma.active).toBe(true);
    expect(back.dma.nextTransferMaster).toBe(320);
    expect(back.dma.portBIsIO).toBe(true);
    // A pre-M5 v2 envelope without audio/dma restores reset defaults.
    delete (parsed.machine as Record<string, unknown>).audio;
    delete (parsed.machine as Record<string, unknown>).dma;
    const legacy = deserializeZxState(JSON.stringify(parsed)).machine as NextMachine;
    expect(legacy.audio.ay.chips[0]!.regs[7]).toBe(0xff);
    expect(Array.from(legacy.audio.dac.channels)).toEqual([0x80, 0x80, 0x80, 0x80]);
    expect(legacy.dma.active).toBe(false);
  });
});

describe('zxs run --wav on the Next profile', () => {
  it('writes a stereo 16-bit WAV driven by Next DMA/DAC audio', async () => {
    const dir = tempDir();
    const bin = join(dir, 'audio.bin');
    // NextReg 0x08=0x18 (DACs on); port 0xDF=0 (SpecDrum A+D=0); jr $
    const code = Uint8Array.from([
      0x01, 0x3b, 0x24,
      0x3e, 0x08,
      0xed, 0x79,
      0x01, 0x3b, 0x25,
      0x3e, 0x18,
      0xed, 0x79,
      0x3e, 0x00,
      0x01, 0xdf, 0x00,
      0xed, 0x79,
      0x18, 0xfe,
    ]);
    writeFileSync(bin, code);
    const wavPath = join(dir, 'next.wav');
    const capture = captureStreams();
    const exit = await runCli(
      [
        'run',
        '--machine',
        'zxnext',
        '--bin',
        bin,
        '--org',
        '0x8000',
        '--frames',
        '1',
        '--wav',
        wavPath,
        '--json',
      ],
      { streams: capture.streams },
    );
    expect(exit).toBe(ExitCode.OK);
    const bytes = readFileSync(wavPath);
    expect(bytes.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(bytes.subarray(8, 12).toString('ascii')).toBe('WAVE');
    expect(bytes.readUInt16LE(20)).toBe(1);
    expect(bytes.readUInt16LE(22)).toBe(2); // stereo
    expect(bytes.readUInt32LE(24)).toBe(44100);
    expect(bytes.readUInt16LE(34)).toBe(16);
    const dataLen = bytes.readUInt32LE(40);
    expect(dataLen).toBeGreaterThan(0);
    expect(bytes.length).toBe(44 + dataLen);
    // DACs dropped to 0x00 -> left/right DAC contribution is 512 each against
    // the rest baseline 1024, i.e. PCM -2048 once the program has run.
    let sawNegative = false;
    for (let offset = 44; offset < bytes.length; offset += 2) {
      if (bytes.readInt16LE(offset) === -2048) {
        sawNegative = true;
        break;
      }
    }
    expect(sawNegative).toBe(true);
  });
});
