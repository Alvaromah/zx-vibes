// ZX Spectrum Next machine layer (M2): the same public contract as the 48K
// Machine, with Z80N enabled, a 2 MiB MMU-mapped RAM, NextReg ports 0x243B/0x253B
// and the 3.5/7/14/28 MHz CPU-speed frame scaling (dna/domain/next-machine.md,
// ADR-0033/ADR-0034).
//
// M2 scope: CPU/RAM/MMU/NextRegs/timing/interrupt skeleton. Video layers
// (palette/Layer2/sprites/tilemap), audio, DMA, copper and raster-accurate
// interrupts are later slices; every unimplemented NextReg is raw R/W storage.
import { step } from "@zx-vibes/cpu";
import { FRAME_T_STATES } from "@zx-vibes/ula";
import { acceptInterrupt, INT_DATA_BUS } from "../interrupt.mjs";
import { RESET_REGISTERS } from "../machine.mjs";
import {
  NEXT_BACKING_PAGES,
  NEXT_PAGE_SIZE,
  NEXT_RAM_PAGES,
  NEXT_RAM_SIZE,
  NEXT_ROM_SIZE,
  createNextMemoryView,
  readNextPage,
  writeNextPage,
} from "./mmu.mjs";
import {
  NEXTREG_ACCESS_PORT,
  NEXTREG_SELECT_PORT,
  nextSpeedMultiplier,
  readNextReg,
  resetNextRegs,
  writeNextReg,
} from "./nextregs.mjs";
import { createNextVideoState, resetNextVideoState } from "./video/state.mjs";
import { advanceNextVideo } from "./video/timeline.mjs";
import { nextInterruptActive } from "./video/raster.mjs";
import {
  readSpriteStatus,
  selectSpriteSlot,
  uploadSpriteAttributeByte,
  uploadSpritePatternByte,
} from "./video/sprites.mjs";
import {
  createAudioState,
  nextAudioLevels,
  renderNextAudioCapturePcm,
  resetAudioState,
} from "./audio/state.mjs";
import { readAudioPort, writeAudioPort, writeBeeperBits } from "./audio/ports.mjs";
import {
  createDmaState,
  readDmaPort,
  resetDmaState,
  writeDmaPort,
} from "./dma.mjs";

const REGISTER_NAMES = [
  "a", "f", "b", "c", "d", "e", "h", "l",
  "a_", "f_", "b_", "c_", "d_", "e_", "h_", "l_",
  "pc", "sp", "i", "r", "iff1", "iff2", "im", "memptr",
  "ixh", "ixl", "iyh", "iyl",
];

const HALT_OPCODE = 0x76;
const EI_OPCODE = 0xfb;
/** Base (3.5 MHz) frame length: 69888 T (312 lines x 224 T). */
export const NEXT_BASE_FRAME_T_STATES = FRAME_T_STATES;
/** NextReg 0x07 bits 1:0 CPU speed: 0=3.5, 1=7, 2=14, 3=28 MHz. */
export const NEXT_CPU_CLOCK_HZ = 3_500_000;
export const NEXT_BANK_COUNT = 112; // 16K banks 0..111 in the 1792 KiB user RAM

/**
 * Direct-boot reset state for the Next profile (no NextZXOS ROM): the Z80 reset
 * registers with IM 1 (the Next default), PC 0x8000 and SP 0xFF00 so a raw binary
 * loaded at the default origin starts on a valid stack (ADR-0034).
 */
export const NEXT_RESET_REGISTERS = Object.freeze({
  ...RESET_REGISTERS,
  pc: 0x8000,
  sp: 0xff00,
  im: 1,
});

function buildRegisters(initial = {}) {
  const reg = {};
  for (const name of REGISTER_NAMES) reg[name] = 0;
  for (const [name, value] of Object.entries(initial)) {
    if (REGISTER_NAMES.includes(name)) reg[name] = value | 0;
  }
  return reg;
}

function defaultIo() {
  return { read: () => 0xff, write: () => {} };
}

/** @param {{ registers?: Record<string, number>, io?: object, clock?: number, ram?: Uint8Array, rom?: Uint8Array, nextRegs?: Uint8Array } } [options] */
export function createNextMachine(options = {}) {
  return new NextMachine(options);
}

export class NextMachine {
  constructor({ registers, io, clock = 0, ram, rom, nextRegs } = {}) {
    /** Machine profile tag (ADR-0033). */
    this.profile = "zxnext";
    this.registers = buildRegisters(registers ?? NEXT_RESET_REGISTERS);
    this.ram =
      ram instanceof Uint8Array && ram.length === NEXT_RAM_SIZE
        ? ram
        : new Uint8Array(NEXT_RAM_SIZE);
    /** 16 KiB optional Next ROM (page 0xFF in slots 0/1); zero when none is supplied. */
    this.rom =
      rom instanceof Uint8Array && rom.length === NEXT_ROM_SIZE
        ? rom
        : new Uint8Array(NEXT_ROM_SIZE);
    /** 256 NextReg bytes; MMU, turbo and M3 video registers are functional. */
    this.nextRegs = new Uint8Array(256);
    /** Next video state: palettes/clips (M3), sprites, copper, raster timeline (M4). */
    this.video = createNextVideoState();
    /** Next audio state: AY/TurboSound chips, 4 DACs, beeper bits, capture log (M5). */
    this.audio = createAudioState();
    /** Next zxnDMA/Zilog DMA controller state (M5). */
    this.dma = createDmaState();
    resetNextRegs(this.nextRegs);
    if (nextRegs instanceof Uint8Array || Array.isArray(nextRegs)) {
      for (let i = 0; i < Math.min(256, nextRegs.length); i += 1) {
        this.nextRegs[i] = nextRegs[i] & 0xff;
      }
      this.nextRegs[0x07] &= 0x03;
      this.video.paletteIndex = this.nextRegs[0x40] & 0xff;
      this.video.lineOffsetPending = this.nextRegs[0x64];
    }
    /** Border colour from port 0xFE writes (hardware reset: black). */
    this.border = 0;
    /** Last value written to port 0x123B (Layer 2 paging/visibility). */
    this.l2Port = 0;
    /** Last normal port 0x123B configuration (bit 4 clear) and relative bank offset. */
    this.l2Config = 0;
    this.l2Offset = 0;
    /** Last value written to port 0x7FFD (bit 3 mirrors ULA shadow display). */
    this.port7ffd = 0;
    this.selectedReg = 0;
    this._externalIo = io ?? defaultIo();
    this._busIo = {
      read: (port) => {
        const p = port & 0xffff;
        if (p === NEXTREG_SELECT_PORT) return this.selectedReg;
        if (p === NEXTREG_ACCESS_PORT) return readNextReg(this, this.selectedReg);
        if (p === 0x123b) return this.l2Port;
        if (p === 0x303b) return readSpriteStatus(this.video.sprites);
        if ((p & 0xff) === 0xff && (this.nextRegs[0x08] & 0x04) !== 0) {
          return (
            (this.nextRegs[0x69] & 0x3f) |
            (this.video.timexInterruptDisable ? 0x40 : 0)
          );
        }
        const audioRead = readAudioPort(this, p);
        if (audioRead !== undefined) return audioRead;
        const lowRead = p & 0xff;
        if (lowRead === 0x6b && (this.nextRegs[0x82] & 0x20) !== 0) {
          return readDmaPort(this);
        }
        if (lowRead === 0x0b && (this.nextRegs[0x85] & 0x02) !== 0) {
          return readDmaPort(this);
        }
        return this._externalIo?.read ? this._externalIo.read(port) : 0xff;
      },
      write: (port, value) => {
        const p = port & 0xffff;
        if (p === NEXTREG_SELECT_PORT) {
          this.selectedReg = value & 0xff;
          return;
        }
        if (p === NEXTREG_ACCESS_PORT) {
          writeNextReg(this, this.selectedReg, value);
          return;
        }
        if (p === 0x303b) {
          selectSpriteSlot(this, value);
          return;
        }
        if ((p & 0xff) === 0x57) {
          uploadSpriteAttributeByte(this, value);
          return;
        }
        if ((p & 0xff) === 0x5b) {
          uploadSpritePatternByte(this, value);
          return;
        }
        if ((p & 0xff) === 0xff) {
          const v = value & 0xff;
          this.nextRegs[0x69] = (this.nextRegs[0x69] & 0xc0) | (v & 0x3f);
          if ((v & 0x40) !== 0) this.video.timexInterruptDisable = true;
          return;
        }
        if (p === 0x123b) {
          const v = value & 0xff;
          this.l2Port = v;
          if ((v & 0x10) !== 0) {
            this.l2Offset = v & 0x07;
          } else {
            this.l2Config = v;
            this.l2Offset = 0;
            this.nextRegs[0x69] =
              (this.nextRegs[0x69] & 0x7f) | ((v & 0x02) << 6);
          }
          return;
        }
        if (p === 0x7ffd) {
          this.port7ffd = value & 0xff;
          this.nextRegs[0x69] =
            (this.nextRegs[0x69] & 0xbf) | ((value & 0x08) << 3);
          return;
        }
        if (writeAudioPort(this, p, value)) return;
        const lowWrite = p & 0xff;
        if (lowWrite === 0x6b && (this.nextRegs[0x82] & 0x20) !== 0) {
          writeDmaPort(this, p, value);
          return;
        }
        if (lowWrite === 0x0b && (this.nextRegs[0x85] & 0x02) !== 0) {
          writeDmaPort(this, p, value);
          return;
        }
        if ((p & 0x0001) === 0) {
          this.border = value & 0x07;
          writeBeeperBits(this, value);
        }
        this._externalIo?.write?.(port, value);
      },
    };
    this.memory = createNextMemoryView(this);
    this.clock = this._normalizeClock(clock);
    this.halted = false;
    this.eiDelay = 0;
    this.tStatesTotal = 0;
    this.frames = 0;
    this.exactContention = false;
    this.romWriteProtect = false;
  }

  get io() {
    return this._externalIo;
  }

  set io(device) {
    this._externalIo = device ?? defaultIo();
  }

  _normalizeClock(t) {
    const frame = this.frameTStates;
    const n = Number.isFinite(t) ? Math.trunc(t) : 0;
    return ((n % frame) + frame) % frame;
  }

  /** Current CPU-clock multiplier (1/2/4/8) from NextReg 0x07. */
  cpuMultiplier() {
    return nextSpeedMultiplier(this.nextRegs);
  }

  /** Effective CPU clock in Hz (3.5 MHz scaled by the turbo setting). */
  cpuClockHz() {
    return NEXT_CPU_CLOCK_HZ * this.cpuMultiplier();
  }

  /** Video-frame length in CPU T-states: 69888 scaled by the turbo multiplier. */
  get frameTStates() {
    return NEXT_BASE_FRAME_T_STATES * nextSpeedMultiplier(this.nextRegs);
  }

  /** ULA frame / raster line interrupt window at CPU T-state `t` (M2/M4). */
  isInterruptActive(t) {
    return nextInterruptActive(this, t, nextSpeedMultiplier(this.nextRegs));
  }

  /** Advance the video/copper timeline for a block of CPU T-states (used by drivers). */
  advanceVideo(tStates) {
    advanceNextVideo(this, tStates, this.cpuMultiplier());
  }

  /** Instantaneous Next audio mixer levels at the current machine time. */
  audioLevels() {
    return nextAudioLevels(this);
  }

  /** Render the Next audio capture to interleaved stereo 16-bit PCM. */
  renderAudioCapturePcm(sampleRate = 44100) {
    return renderNextAudioCapturePcm(this, sampleRate);
  }

  /** Called when NextReg 0x07 changes speed: keep the same point in the video frame. */
  rescaleFrameClock(oldMultiplier, newMultiplier) {
    const newFrame = NEXT_BASE_FRAME_T_STATES * newMultiplier;
    const scaled = Math.floor((this.clock * newMultiplier) / oldMultiplier);
    this.clock = Math.min(newFrame - 1, Math.max(0, scaled));
  }

  /** ROM write-protect floor: the MMU decides ROM vs RAM, so the CPU floor is 0. */
  romTop() {
    return 0;
  }

  readNextReg(reg) {
    return readNextReg(this, reg);
  }

  writeNextReg(reg, value) {
    writeNextReg(this, reg, value);
  }

  /** Load a 16 KiB bank (0..111) into pages bank*2 and bank*2+1. */
  loadBank(bank, bytes) {
    if (!Number.isInteger(bank) || bank < 0 || bank >= NEXT_BANK_COUNT) {
      throw new Error(`Invalid Next 16K bank ${bank} (expected 0..${NEXT_BANK_COUNT - 1})`);
    }
    if (bytes.length > 0x4000) {
      throw new Error(`Next bank ${bank} data is ${bytes.length} bytes (max 16384)`);
    }
    const start = bank * 2 * NEXT_PAGE_SIZE;
    this.ram.fill(0, start, start + 0x4000);
    this.ram.set(bytes, start);
    return bytes.length;
  }

  /** A view of a bank's 16 KiB of backing RAM (read/write; bank 0..111). */
  bankBytes(bank) {
    if (!Number.isInteger(bank) || bank < 0 || bank >= NEXT_BANK_COUNT) {
      throw new Error(`Invalid Next 16K bank ${bank} (expected 0..${NEXT_BANK_COUNT - 1})`);
    }
    const start = bank * 2 * NEXT_PAGE_SIZE;
    return this.ram.subarray(start, start + 0x4000);
  }

  /** Read one byte from a RAM page (0..223), bypassing the MMU. */
  readPage(page, offset = 0) {
    return readNextPage(this, page, offset);
  }

  /** Write bytes into a RAM page (0..223), bypassing the MMU. */
  writePage(page, bytes, offset = 0) {
    return writeNextPage(this, page, bytes, offset);
  }

  /** Power-on/direct-boot reset: zero RAM, reset NextRegs/MMU, boot registers, clock 0. */
  reset() {
    this.registers = buildRegisters(NEXT_RESET_REGISTERS);
    this.ram.fill(0);
    resetNextRegs(this.nextRegs);
    resetNextVideoState(this.video);
    resetAudioState(this.audio);
    resetDmaState(this.dma);
    this.video.paletteIndex = this.nextRegs[0x40] & 0xff;
    this.selectedReg = 0;
    this.border = 0;
    this.l2Port = 0;
    this.l2Config = 0;
    this.l2Offset = 0;
    this.port7ffd = 0;
    this.clock = 0;
    this.halted = false;
    this.eiDelay = 0;
    this.tStatesTotal = 0;
    this.frames = 0;
    return this;
  }

  /** Execute one Z80N instruction with the Next memory/NextReg bus. */
  stepInstruction() {
    const reg = this.registers;
    const pcBefore = reg.pc & 0xffff;
    const opcode = this.memory[pcBefore];
    const multiplierBefore = this.cpuMultiplier();
    const result = step({
      registers: reg,
      memory: this.memory,
      io: this._busIo,
      cpu: "z80n",
    });
    this.registers = result.registers;
    const tStates = result.tStates;
    const frame = this.frameTStates;
    this.clock = (this.clock + tStates) % frame;
    this.tStatesTotal += tStates;
    advanceNextVideo(this, tStates, multiplierBefore);
    const pcAfter = this.registers.pc & 0xffff;
    this.halted =
      (opcode === HALT_OPCODE && pcAfter === pcBefore) ||
      ((opcode === 0xdd || opcode === 0xfd) &&
        pcAfter === ((pcBefore + 1) & 0xffff) &&
        this.memory[pcAfter] === HALT_OPCODE);
    return { tStates, contention: 0, halted: this.halted };
  }

  _acceptInterrupt(dataBus = INT_DATA_BUS) {
    const multiplierBefore = this.cpuMultiplier();
    const result = acceptInterrupt({
      registers: this.registers,
      memory: this.memory,
      halted: this.halted,
      dataBus,
      romTop: 0,
    });
    this.registers = result.registers;
    this.halted = false;
    this.eiDelay = 0;
    const frame = this.frameTStates;
    this.clock = (this.clock + result.tStates) % frame;
    this.tStatesTotal += result.tStates;
    advanceNextVideo(this, result.tStates, multiplierBefore);
    return result;
  }

  _interruptArmed() {
    return Boolean(this.registers.iff1) && this.eiDelay === 0;
  }

  /** Run one whole video frame with the once-per-frame interrupt at instruction boundaries. */
  runFrame({ dataBus = INT_DATA_BUS } = {}) {
    const start = this.tStatesTotal;
    let accepted = 0;
    let intTaken = false;
    const budget = this.frameTStates - this.clock;
    let elapsed = 0;
    while (elapsed < budget) {
      const signalActive = this.isInterruptActive(this.clock);
      if (!signalActive) intTaken = false;
      const active = this._interruptArmed() && signalActive;
      if (!intTaken && active) {
        const before = this.tStatesTotal;
        this._acceptInterrupt(dataBus);
        elapsed += this.tStatesTotal - before;
        accepted += 1;
        intTaken = true;
        continue;
      }
      const wasEi = this.memory[this.registers.pc & 0xffff] === EI_OPCODE;
      if (this.eiDelay > 0) this.eiDelay -= 1;
      const before = this.tStatesTotal;
      this.stepInstruction();
      elapsed += this.tStatesTotal - before;
      if (wasEi) this.eiDelay = 1;
    }
    this.frames += 1;
    return { tStates: this.tStatesTotal - start, accepted };
  }
}

export { NEXT_BACKING_PAGES, NEXT_RAM_PAGES };
