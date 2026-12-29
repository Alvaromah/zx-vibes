// Layer 2 (M3, dna/domain/next-video.md; SpecNext Wiki Layer 2 / Layer 2 Control):
//   - 256x192x8bpp at global (32,32)..(287,223), 48 KiB (3 banks);
//   - 320x256x8bpp transposed, 80 KiB (5 banks), global (0,0)..(319,255);
//   - 640x256x4bpp transposed, 80 KiB, half-width pixels (2 per global column);
//   - toroidal X/Y scroll, clip window (X doubled/quadrupled for the wide modes),
//     palette offset (NextReg 0x70 low nibble), global transparency (0x14).
import {
  isTransparentColour,
  paletteEntry,
  paletteEntryColour,
  paletteEntryPriority,
} from "./palette.mjs";

const NEXT_RAM_16K_BANKS = 112; // banks 0..111 (2 MiB backing, 1792 KiB user RAM)

/** Whether Layer 2 is visible (NextReg 0x69 bit 7, aliased by port 0x123B bit 1). */
export function layer2Visible(nextRegs) {
  return (nextRegs[0x69] & 0x80) !== 0;
}

/** Layer 2 resolution code: 0=256x192x8, 1=320x256x8, 2=640x256x4, 3=invalid. */
export function layer2Mode(nextRegs) {
  return (nextRegs[0x70] >> 4) & 0x03;
}

/** Layer 2 X scroll: 9-bit in 320/640 modes (0..319), 8-bit in 256x192 mode. */
export function layer2ScrollX(nextRegs) {
  return nextRegs[0x16] | ((nextRegs[0x71] & 0x01) << 8);
}

function layer2Byte(machine, byteOffset) {
  if (byteOffset < 0) return 0;
  const bank = (machine.nextRegs[0x12] & 0x7f) + Math.floor(byteOffset / 0x4000);
  if (bank >= NEXT_RAM_16K_BANKS) return 0;
  const address = bank * 0x4000 + (byteOffset & 0x3fff);
  return machine.ram[address] & 0xff;
}

function paletteOffsetIndex(pixelByte, paletteOffset) {
  const high = ((pixelByte >> 4) + paletteOffset) & 0x0f;
  return (high << 4) | (pixelByte & 0x0f);
}

function layer2Sample(machine, index) {
  const entry = paletteEntry(machine.video, machine.nextRegs, "layer2", index);
  const colour = paletteEntryColour(entry);
  if (isTransparentColour(colour, machine.nextRegs)) return null;
  return { colour, priority: paletteEntryPriority(entry) };
}

/**
 * Sample Layer 2 at a global display coordinate (0..319, 0..255). `half` selects
 * one of the two half-width pixel columns in 640x256x4bpp mode (0=left, 1=right).
 * Returns `{ colour, priority }` or null when transparent/clipped/outside the layer.
 */
export function sampleLayer2Pixel(machine, globalX, globalY, half = 0) {
  const nextRegs = machine.nextRegs;
  if (!layer2Visible(nextRegs)) return null;
  const gx = globalX | 0;
  const gy = globalY | 0;
  const mode = layer2Mode(nextRegs);
  const paletteOffset = nextRegs[0x70] & 0x0f;
  const clip = machine.video.clips[0];
  const scrollY = nextRegs[0x17] & 0xff;

  if (mode === 0) {
    // 256x192x8bpp: local coordinates 0..255 / 0..191 at global (32,32).
    if (gx < 32 || gx > 287 || gy < 32 || gy > 223) return null;
    const lx = gx - 32;
    const ly = gy - 32;
    if (lx < clip.x1 || lx > clip.x2 || ly < clip.y1 || ly > clip.y2) return null;
    const sx = (lx + (nextRegs[0x16] & 0xff)) % 256;
    const sy = (ly + (scrollY % 192)) % 192;
    const pixel = layer2Byte(machine, sy * 256 + sx);
    return layer2Sample(machine, paletteOffsetIndex(pixel, paletteOffset));
  }

  if (mode === 1) {
    // 320x256x8bpp: transposed (x*256+y), clip X doubled.
    if (gx < 0 || gx > 319 || gy < 0 || gy > 255) return null;
    if (gx < clip.x1 * 2 || gx > clip.x2 * 2 + 1) return null;
    if (gy < clip.y1 || gy > clip.y2) return null;
    const sx = (gx + layer2ScrollX(nextRegs)) % 320;
    const sy = (gy + scrollY) % 256;
    const pixel = layer2Byte(machine, sx * 256 + sy);
    return layer2Sample(machine, paletteOffsetIndex(pixel, paletteOffset));
  }

  if (mode === 2) {
    // 640x256x4bpp: half-width pixels, 2 adjacent columns per byte (MSN left),
    // clip X quadrupled, X scroll by two pixel columns per unit.
    if (gx < 0 || gx > 319 || gy < 0 || gy > 255) return null;
    const column = gx * 2 + (half & 1);
    if (column < clip.x1 * 4 || column > clip.x2 * 4 + 3) return null;
    if (gy < clip.y1 || gy > clip.y2) return null;
    const scrollColumns = (layer2ScrollX(nextRegs) * 2) % 640;
    const sourceColumn = (column + scrollColumns) % 640;
    const sy = (gy + scrollY) % 256;
    const pixel = layer2Byte(machine, (sourceColumn >> 1) * 256 + sy);
    const nibble = (sourceColumn & 1) === 0 ? pixel >> 4 : pixel & 0x0f;
    return layer2Sample(machine, (paletteOffset << 4) | nibble);
  }

  return null; // mode 3 ("do not use")
}
