// Enhanced ULA layer (M3/M4, dna/domain/next-video.md, next-advanced-video.md):
// standard ULA + ULANext, ULA shadow bank 7, Timex screen1 / hi-colour / hi-res
// modes, and LoRes/Radastan replacing the ULA picture (same clip, palette,
// transparency and border rules). ULA+ remains a later slice (ADR-0036).
import { attributeAddress, displayByteAddress, flashPhase } from "@zx-vibes/ula";
import {
  fallbackColour9,
  isTransparentColour,
  paletteEntry,
  paletteEntryColour,
} from "./palette.mjs";

const DISPLAY_BASE = 0x4000;
const VALID_ULANEXT_MASKS = new Set([1, 3, 7, 15, 31, 63, 127, 255]);

/** Source 16K bank for the ULA display: 5, or 7 when ULA shadow display is enabled. */
export function ulaScreenBank(nextRegs) {
  return (nextRegs[0x69] & 0x40) !== 0 ? 7 : 5;
}

/** The 6912-byte ULA screen image (bitmap + attributes) from bank 5 or 7. */
export function readUlaImage(machine) {
  const bank = ulaScreenBank(machine.nextRegs);
  const bytes = machine.bankBytes(bank);
  return bytes.slice(0, 0x1b00);
}

/** ULA clip window (NextReg 0x1A) contains active pixel (x,y). */
export function ulaClipContains(video, x, y) {
  const clip = video.clips[2];
  return x >= clip.x1 && x <= clip.x2 && y >= clip.y1 && y <= clip.y2;
}

function ulaNextColour(machine, attr, pixelEn) {
  const nextRegs = machine.nextRegs;
  const format = nextRegs[0x42] & 0xff;
  const valid = VALID_ULANEXT_MASKS.has(format);
  if (pixelEn) {
    const index = attr & format;
    const colour = paletteEntryColour(paletteEntry(machine.video, nextRegs, "ula", index));
    return isTransparentColour(colour, nextRegs) ? null : colour;
  }
  if (!valid || format === 0xff) return fallbackColour9(nextRegs);
  const inkBits = Math.log2(format + 1);
  const index = 0x80 | (attr >> inkBits);
  const colour = paletteEntryColour(paletteEntry(machine.video, nextRegs, "ula", index));
  return isTransparentColour(colour, nextRegs) ? null : colour;
}

function ulaStandardColour(machine, attr, pixelEn) {
  const nextRegs = machine.nextRegs;
  const ink = attr & 0x07;
  const paper = (attr >> 3) & 0x07;
  const bright = (attr & 0x40) !== 0 ? 0x08 : 0;
  const index = (pixelEn ? 0 : 0x10) | bright | (pixelEn ? ink : paper);
  const colour = paletteEntryColour(paletteEntry(machine.video, nextRegs, "ula", index));
  return isTransparentColour(colour, nextRegs) ? null : colour;
}

function mapUlaColour(machine, attr, pixelEn) {
  return (machine.nextRegs[0x43] & 0x01) !== 0
    ? ulaNextColour(machine, attr, pixelEn)
    : ulaStandardColour(machine, attr, pixelEn);
}

function timexHiresAttr(nextRegs) {
  const ink = (nextRegs[0x69] >> 3) & 0x07;
  const paper = (~ink) & 0x07;
  return 0x40 | (paper << 3) | ink;
}

function timexMode(machine) {
  // ULA shadow (bank 7) takes priority over Timex extended modes.
  if ((machine.nextRegs[0x69] & 0x40) !== 0) return 0;
  return machine.nextRegs[0x69] & 0x07;
}

/** LoRes / Radastan pixel replacing the ULA picture at active dot (x,y). */
export function sampleLoresPixel(machine, x, y) {
  const nextRegs = machine.nextRegs;
  if ((nextRegs[0x68] & 0x80) !== 0) return null;
  if (!ulaClipContains(machine.video, x, y)) return null;
  const scrollX = nextRegs[0x32] & 0xff;
  const scrollY = nextRegs[0x33] & 0xff;
  const sx = (x + scrollX) & 0xff;
  const sy = (y + scrollY) % 192;
  const px = sx >> 1;
  const py = sy >> 1;
  const control = nextRegs[0x6a] & 0xff;
  const radastan = (control & 0x20) !== 0;
  const offset = control & 0x0f;
  const bank5 = machine.bankBytes(5);
  let index;
  if (radastan) {
    const screen = (((control >> 4) & 1) ^ (nextRegs[0x69] & 1)) !== 0;
    const base = screen ? 0x2000 : 0x0000;
    const byte = bank5[base + py * 64 + (px >> 1)] & 0xff;
    const nibble = (px & 1) === 0 ? byte >> 4 : byte & 0x0f;
    index = ((offset & 0x0f) << 4) | nibble;
  } else {
    const address =
      py < 48
        ? py * 128 + px
        : 0x2000 + (py - 48) * 128 + px;
    const byte = bank5[address] & 0xff;
    const high = ((byte >> 4) + offset) & 0x0f;
    index = (high << 4) | (byte & 0x0f);
  }
  const colour = paletteEntryColour(paletteEntry(machine.video, nextRegs, "ula", index));
  return isTransparentColour(colour, nextRegs) ? null : colour;
}

function renderStandardUla(machine, x, y, frame, mode) {
  const nextRegs = machine.nextRegs;
  const bank = ulaScreenBank(nextRegs);
  const bytes = machine.bankBytes(bank);
  const displayOffset = displayByteAddress(x, y) - DISPLAY_BASE;
  const attrOffset = attributeAddress(x, y) - DISPLAY_BASE;
  let bitmapOffset = displayOffset;
  let attr = bytes[attrOffset] & 0xff;
  if (mode === 1) {
    bitmapOffset = 0x2000 + displayOffset; // Timex screen 1 (second 6K bitmap)
  } else if (mode === 2) {
    // Timex hi-colour: attributes share the bitmap's interleaved layout at +0x2000.
    attr = bytes[0x2000 + displayOffset] & 0xff;
  }
  const displayByte = bytes[bitmapOffset] & 0xff;
  const pixelOn = ((displayByte >> (7 - (x & 7))) & 1) !== 0;
  const ulanext = (nextRegs[0x43] & 0x01) !== 0;
  const flashOn = !ulanext && (attr & 0x80) !== 0 && flashPhase(frame) !== 0;
  const pixelEn = pixelOn !== flashOn;
  return mapUlaColour(machine, attr, pixelEn);
}

function renderTimexHires(machine, x, y, half) {
  const nextRegs = machine.nextRegs;
  const bytes = machine.bankBytes(5);
  const hc = x * 2 + (half & 1);
  const byteColumn = hc >> 3;
  const bit = 7 - (hc & 7);
  const bufferOffset = (byteColumn & 1) === 0 ? 0x0000 : 0x2000;
  const logicalColumn = byteColumn >> 1;
  const displayOffset = displayByteAddress(logicalColumn * 8, y) - DISPLAY_BASE;
  const displayByte = bytes[bufferOffset + displayOffset] & 0xff;
  const pixelOn = ((displayByte >> bit) & 1) !== 0;
  const attr = timexHiresAttr(nextRegs);
  return mapUlaColour(machine, attr, pixelOn);
}

/**
 * The 9-bit RGB colour of the ULA layer at active pixel (x,y), or null when the
 * layer is transparent there (ULA disabled, clipped, or colour == NextReg 0x14).
 * `half` selects the half-width pixel in Timex hi-res mode (0 left, 1 right).
 */
export function renderUlaPixel(
  machine,
  x,
  y,
  frame = 0,
  half = 0,
  ignoreDisable = false,
) {
  const nextRegs = machine.nextRegs;
  if (!ignoreDisable && (nextRegs[0x68] & 0x80) !== 0) return null;
  if ((nextRegs[0x15] & 0x80) !== 0) return sampleLoresPixel(machine, x, y);
  if (!ulaClipContains(machine.video, x, y)) return null;
  const mode = timexMode(machine);
  if (mode === 6) return renderTimexHires(machine, x, y, half);
  return renderStandardUla(machine, x, y, frame, mode);
}

function ulaPaletteColour(machine, index) {
  const colour = paletteEntryColour(paletteEntry(machine.video, machine.nextRegs, "ula", index));
  return colour;
}

/**
 * The ULA border colour as 9-bit RGB: palette entry 16+border in standard ULA,
 * 128+border in ULANext, Timex hi-res complement paper+border, or the fallback
 * colour for full-ink/invalid ULANext masks.
 */
export function ulaBorderColour9(machine, colour = machine.border) {
  const nextRegs = machine.nextRegs;
  const border = colour & 0x07;
  const ulanext = (nextRegs[0x43] & 0x01) !== 0;
  const mode = timexMode(machine);
  if (mode === 6) {
    const attr = timexHiresAttr(nextRegs);
    if (ulanext) {
      const format = nextRegs[0x42] & 0xff;
      if (!VALID_ULANEXT_MASKS.has(format) || format === 0xff) return fallbackColour9(nextRegs);
      const inkBits = Math.log2(format + 1);
      const paperIndex = 0x80 | (attr >> inkBits);
      return ulaPaletteColour(machine, 0x80 | (paperIndex & 0x07));
    }
    const ink = (nextRegs[0x69] >> 3) & 0x07;
    return ulaPaletteColour(machine, 0x18 | ((~ink) & 0x07));
  }
  if (ulanext) {
    const format = nextRegs[0x42] & 0xff;
    if (!VALID_ULANEXT_MASKS.has(format) || format === 0xff) return fallbackColour9(nextRegs);
    return ulaPaletteColour(machine, 0x80 | border);
  }
  return ulaPaletteColour(machine, 0x10 | border);
}
