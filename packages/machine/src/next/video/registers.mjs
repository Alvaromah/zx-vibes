// Next video register handlers (M3, dna/domain/next-video.md, ADR-0035):
//   - clips 0x18..0x1B + index control 0x1C;
//   - palette protocol 0x40/0x41/0x43/0x44;
//   - clip/palette reset defaults and the nexload boot defaults for `.nex`.
import {
  resetClipWindows,
  resetPalettePair,
  resetVideoState,
  seedDefaultPalettes,
  writePalette8,
  writePalette9Byte,
} from "./palette.mjs";
import { readCopperReg, writeCopperReg } from "./copper.mjs";
import {
  readSpriteAttribute,
  selectSpriteNextReg,
  writeSpriteNextRegAttribute,
} from "./sprites.mjs";
import { activeVideoLine } from "./raster.mjs";

export const NEXTREG_PALETTE_INDEX = 0x40;
export const NEXTREG_PALETTE_VALUE8 = 0x41;
export const NEXTREG_ULANEXT_FORMAT = 0x42;
export const NEXTREG_PALETTE_CONTROL = 0x43;
export const NEXTREG_PALETTE_VALUE9 = 0x44;
export const NEXTREG_FALLBACK_COLOUR = 0x4a;
export const NEXTREG_SPRITE_TRANSPARENCY = 0x4b;
export const NEXTREG_TILEMAP_TRANSPARENCY = 0x4c;
export const NEXTREG_ULA_CONTROL = 0x68;
export const NEXTREG_DISPLAY_CONTROL1 = 0x69;
export const NEXTREG_LAYER2_CONTROL = 0x70;
export const NEXTREG_LAYER2_SCROLL_X_MSB = 0x71;

const CLIP_NAMES = ["x1", "x2", "y1", "y2"];

/** Read a video-owned NextReg, or undefined when the register is plain storage. */
export function readVideoReg(machine, reg) {
  const video = machine.video;
  if (reg === 0x1e) return (activeVideoLine(machine) >> 8) & 0x01;
  if (reg === 0x1f) return activeVideoLine(machine) & 0xff;
  if (reg === 0x22) {
    const stored = machine.nextRegs[0x22] & 0x07;
    const signal =
      typeof machine.isInterruptActive === "function"
        ? machine.isInterruptActive(machine.clock)
        : false;
    return stored | (signal ? 0x80 : 0x00);
  }
  if (reg === 0x34) return video.sprites.nextRegIndex & 0x7f;
  if (reg >= 0x35 && reg <= 0x39) {
    return readSpriteAttribute(
      video.sprites,
      video.sprites.nextRegIndex,
      reg - 0x35,
    );
  }
  if (reg >= 0x61 && reg <= 0x62) return readCopperReg(video.copper, reg) ?? 0;
  if (reg >= 0x18 && reg <= 0x1b) {
    const clip = video.clips[reg - 0x18];
    return clip[CLIP_NAMES[clip.index & 3]] & 0xff;
  }
  if (reg === 0x1c) {
    const l2 = video.clips[0].index & 3;
    const sprites = video.clips[1].index & 3;
    const ula = video.clips[2].index & 3;
    const tilemap = video.clips[3].index & 3;
    return (tilemap << 6) | (ula << 4) | (sprites << 2) | l2;
  }
  if (reg === 0x40) return video.paletteIndex & 0xff;
  if (reg === 0x41) return video.paletteLast8 & 0xff;
  if (reg === 0x44) return video.paletteLastSecond & 0xff;
  return undefined;
}

/** Write a video-owned NextReg; returns true when the register is handled here. */
export function writeVideoReg(machine, reg, value) {
  const video = machine.video;
  const v = value & 0xff;
  if (reg === 0x1e || reg === 0x1f) return true; // read-only active line
  if (reg === 0x22) {
    machine.nextRegs[0x22] = v & 0x07;
    return true;
  }
  if (reg === 0x23) {
    machine.nextRegs[0x23] = v;
    return true;
  }
  if (reg === 0x34) {
    selectSpriteNextReg(machine, v);
    return true;
  }
  if (reg >= 0x35 && reg <= 0x39) {
    writeSpriteNextRegAttribute(machine, reg - 0x35, v, false);
    return true;
  }
  if (reg >= 0x75 && reg <= 0x79) {
    writeSpriteNextRegAttribute(machine, reg - 0x75, v, true);
    return true;
  }
  if (reg >= 0x60 && reg <= 0x63) return writeCopperReg(machine, reg, v);
  if (reg === 0x64) {
    machine.nextRegs[0x64] = v;
    video.lineOffsetPending = v;
    return true;
  }
  if (reg >= 0x18 && reg <= 0x1b) {
    const clip = video.clips[reg - 0x18];
    const name = CLIP_NAMES[clip.index & 3];
    clip[name] = v;
    clip.index = (clip.index + 1) & 3;
    return true;
  }
  if (reg === 0x1c) {
    if ((v & 0x01) !== 0) video.clips[0].index = 0;
    if ((v & 0x02) !== 0) video.clips[1].index = 0;
    if ((v & 0x04) !== 0) video.clips[2].index = 0;
    if ((v & 0x08) !== 0) video.clips[3].index = 0;
    machine.nextRegs[0x1c] = v;
    return true;
  }
  if (reg === 0x40) {
    video.paletteIndex = v;
    resetPalettePair(video);
    machine.nextRegs[0x40] = v;
    return true;
  }
  if (reg === 0x41) {
    writePalette8(video, machine.nextRegs, v);
    machine.nextRegs[0x41] = v;
    return true;
  }
  if (reg === 0x43) {
    machine.nextRegs[0x43] = v;
    resetPalettePair(video);
    return true;
  }
  if (reg === 0x44) {
    writePalette9Byte(video, machine.nextRegs, v);
    machine.nextRegs[0x44] = v;
    return true;
  }
  return false;
}

/** Hardware soft-reset values for the video NextRegs (no palette seed beyond video reset). */
export function videoResetRegDefaults(nextRegs) {
  nextRegs[0x09] = 0; // sprite/port lockstep off, AY mono defaults, scanlines off
  nextRegs[0x12] = 8; // Layer 2 active 16K bank (core reset default, banks 8..10)
  nextRegs[0x13] = 11; // Layer 2 shadow bank (banks 11..13)
  nextRegs[0x14] = 0xe3; // global transparency colour
  nextRegs[0x15] = 0; // sprites off, priority SLU, LoRes off
  nextRegs[0x16] = 0; // Layer 2 X scroll LSB
  nextRegs[0x17] = 0; // Layer 2 Y scroll
  nextRegs[0x1e] = 0;
  nextRegs[0x1f] = 0;
  nextRegs[0x22] = 0; // ULA frame INT on, line INT off, line MSB 0
  nextRegs[0x23] = 0; // line interrupt LSB
  nextRegs[0x2f] = 0; // tilemap X scroll MSB
  nextRegs[0x30] = 0; // tilemap X scroll LSB
  nextRegs[0x31] = 0; // tilemap Y scroll
  nextRegs[0x32] = 0; // LoRes X scroll
  nextRegs[0x33] = 0; // LoRes Y scroll
  nextRegs[0x40] = 0; // palette index
  nextRegs[0x42] = 0x07; // ULANext ink mask (core 3.0 reset)
  nextRegs[0x43] = 0; // ULA 1st write palette, all active first, ULANext off
  nextRegs[0x4a] = 0xe3; // fallback colour
  nextRegs[0x4b] = 0xe3; // sprite transparency index
  nextRegs[0x4c] = 0x0f; // tilemap transparency index
  nextRegs[0x68] = 0; // ULA output enabled, ULA+ off
  nextRegs[0x64] = 0; // vertical line count offset (core 3.1.5)
  nextRegs[0x69] = 0; // Layer 2 disabled, ULA shadow off, Timex 0
  nextRegs[0x6a] = 0; // LoRes control (soft reset 0)
  nextRegs[0x6b] = 0; // tilemap control, disabled
  nextRegs[0x6c] = 0; // default tilemap attribute
  nextRegs[0x6e] = 0x2c; // tilemap base address default 0x6C00
  nextRegs[0x6f] = 0x0c; // tile definitions base default 0x4C00
  nextRegs[0x70] = 0; // Layer 2 256x192x8bpp, palette offset 0
  nextRegs[0x71] = 0; // Layer 2 X scroll MSB
}

/**
 * Boot a `.nex` with preserve-NextRegs=0 the way nexload does: video registers,
 * clip windows and palettes reset to the loader defaults (Layer 2 banks 9/12,
 * fallback black, sprites-enabled SLU priority, ULA/Layer 2/Sprites default palettes).
 */
export function applyNexLoaderDefaults(machine) {
  const regs = machine.nextRegs;
  regs[0x12] = 9;
  regs[0x13] = 12;
  regs[0x14] = 0xe3;
  regs[0x15] = 0x01;
  regs[0x16] = 0;
  regs[0x17] = 0;
  regs[0x40] = 0;
  regs[0x42] = 0x0f;
  regs[0x4a] = 0x00;
  regs[0x4b] = 0xe3;
  regs[0x4c] = 0x0f;
  regs[0x68] = 0;
  regs[0x69] = 0;
  regs[0x70] = 0;
  regs[0x71] = 0;

  const video = machine.video;
  video.palettes.fill(0);
  video.paletteIndex = 0;
  video.palettePending = false;
  video.paletteLast8 = 0;
  video.paletteLastSecond = 0;
  seedDefaultPalettes(video);
  resetClipWindows(video);
  regs[0x43] = 0x20; // nexload leaves the Sprites-first palette selected for writes
}

export { resetVideoState };
