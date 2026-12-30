// ZX Spectrum Next NextReg bus (M2/M3, dna/domain/next-machine.md,
// dna/domain/next-video.md):
//   - port 0x243B selects a register (read returns the selection);
//   - port 0x253B reads/writes the selected register.
// Functional registers: 0x07 (CPU speed), 0x50..0x57 (MMU), and the M3 video
// group (0x12/0x13/0x14/0x15/0x16/0x17/0x18..0x1C, 0x40..0x44, 0x4A..0x4C,
// 0x68..0x71). Remaining registers are raw 8-bit storage until their slices land.
import { NEXT_MMU_FIRST_REG, NEXT_MMU_RESET, NEXT_MMU_SLOTS } from "./mmu.mjs";
import {
  readVideoReg,
  videoResetRegDefaults,
  writeVideoReg,
} from "./video/registers.mjs";
import { audioResetRegDefaults } from "./audio/control.mjs";
import { writeAudioReg } from "./audio/registers.mjs";

export const NEXTREG_SELECT_PORT = 0x243b;
export const NEXTREG_ACCESS_PORT = 0x253b;
export const NEXTREG_TURBO = 0x07;
/** CPU speed bits 1:0 -> CPU/base clock multiplier: 3.5, 7, 14, 28 MHz. */
export const NEXT_SPEED_MULTIPLIERS = Object.freeze([1, 2, 4, 8]);

export function resetNextRegs(nextRegs) {
  nextRegs.fill(0);
  for (let slot = 0; slot < NEXT_MMU_SLOTS; slot += 1) {
    nextRegs[NEXT_MMU_FIRST_REG + slot] = NEXT_MMU_RESET[slot];
  }
  videoResetRegDefaults(nextRegs);
  audioResetRegDefaults(nextRegs);
}

/** The current CPU clock multiplier (1/2/4/8) from NextReg 0x07 bits 1:0. */
export function nextSpeedMultiplier(nextRegs) {
  return NEXT_SPEED_MULTIPLIERS[nextRegs[NEXTREG_TURBO] & 0x03] ?? 1;
}

/** Read a NextReg (video-owned registers compute their value from video state). */
export function readNextReg(machine, reg) {
  const r = reg & 0xff;
  const videoValue = readVideoReg(machine, r);
  if (videoValue !== undefined) return videoValue;
  return machine.nextRegs[r] ?? 0;
}

/** Write a NextReg: MMU maps live; turbo rescales the clock; video handles side effects. */
export function writeNextReg(machine, reg, value) {
  const r = reg & 0xff;
  const v = value & 0xff;
  if (r === NEXTREG_TURBO) {
    const oldMultiplier = nextSpeedMultiplier(machine.nextRegs);
    machine.nextRegs[r] = v & 0x03;
    const newMultiplier = nextSpeedMultiplier(machine.nextRegs);
    if (newMultiplier !== oldMultiplier) {
      machine.rescaleFrameClock(oldMultiplier, newMultiplier);
    }
    return;
  }
  if (writeVideoReg(machine, r, v)) return;
  if (writeAudioReg(machine, r, v)) return;
  machine.nextRegs[r] = v;
}
