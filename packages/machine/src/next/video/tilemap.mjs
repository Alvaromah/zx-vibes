// ZX Spectrum Next hardware tilemap (M4, dna/domain/next-advanced-video.md,
// ADR-0036): 40x32 or 80x32 cells over the 320x256 (640x256 half-width in 80
// column) wide area, map + 256/512 tile definitions in bank 5 / first 8 KiB of
// bank 7, 4-bit tiles or 1-bit text mode, rotate-then-mirror orientations,
// palette offset, toroidal scroll, clip window, transparency and ULA priority bit.
import {
  isTransparentColour,
  paletteEntryColour,
  paletteEntryFromBank,
  NEXT_PALETTE_BANK_TILEMAP1,
  NEXT_PALETTE_BANK_TILEMAP2,
} from "./palette.mjs";

/** Block-RAM read used by the tilemap: bank 5 (16 KiB) or bank 7 first 8 KiB. */
export function readTilemapMemory(machine, bank7, offset) {
  const address = offset | 0;
  if (bank7) {
    return machine.bankBytes(7)[address & 0x1fff] & 0xff;
  }
  return machine.bankBytes(5)[address & 0x3fff] & 0xff;
}

export function tilemapEnabled(nextRegs) {
  return (nextRegs[0x6b] & 0x80) !== 0;
}

function tilemapPaletteColour(machine, paletteSecondary, index) {
  const bank = paletteSecondary
    ? NEXT_PALETTE_BANK_TILEMAP2
    : NEXT_PALETTE_BANK_TILEMAP1;
  const entry = paletteEntryFromBank(machine.video, bank, index);
  return paletteEntryColour(entry);
}

/**
 * Sample the tilemap layer at global wide-area pixel. For 40-column modes pass
 * `half = 0`; for 80-column modes each global unit has two half-width columns
 * (`half = 0` left, `half = 1` right), matching the 640x256x4 Layer 2 convention.
 * Returns `{ colour, aboveUla }` or null when disabled/clipped/transparent.
 */
export function sampleTilemapPixel(machine, globalX, globalY, half = 0) {
  const nextRegs = machine.nextRegs;
  if (!tilemapEnabled(nextRegs)) return null;
  const control = nextRegs[0x6b];
  const wide = (control & 0x40) !== 0;
  const noAttributes = (control & 0x20) !== 0;
  const paletteSecondary = (control & 0x10) !== 0;
  const textMode = (control & 0x08) !== 0;
  const tiles512 = (control & 0x02) !== 0;
  const forceTop = (control & 0x01) !== 0;
  const column = wide ? globalX * 2 + (half & 1) : globalX;
  const gy = globalY;
  if (gy < 0 || gy > 255) return null;
  const clip = machine.video.clips[3];
  if (wide) {
    if (column < clip.x1 * 4 || column > clip.x2 * 4 + 3) return null;
  } else if (column < clip.x1 * 2 || column > clip.x2 * 2 + 1) {
    return null;
  }
  if (gy < clip.y1 || gy > clip.y2) return null;

  const width = wide ? 640 : 320;
  const scrollX = (nextRegs[0x30] & 0xff) | ((nextRegs[0x2f] & 0x03) << 8);
  const scrollY = nextRegs[0x31] & 0xff;
  const sx = (((column + scrollX) % width) + width) % width;
  const sy = (gy + scrollY) & 0xff;
  const columns = wide ? 80 : 40;
  const tileColumn = sx >> 3;
  const tileRow = sy >> 3;
  const pixelX = sx & 7;
  const pixelY = sy & 7;

  const mapBase = (nextRegs[0x6e] & 0x3f) << 8;
  const mapBank7 = (nextRegs[0x6e] & 0x80) !== 0;
  const entryBytes = noAttributes ? 1 : 2;
  const mapAddress = mapBase + (tileRow * columns + tileColumn) * entryBytes;
  const tileByte = readTilemapMemory(machine, mapBank7, mapAddress);
  const attr = noAttributes
    ? nextRegs[0x6c] & 0xff
    : readTilemapMemory(machine, mapBank7, mapAddress + 1);
  let tileNumber = tileByte;
  if (tiles512) tileNumber |= (attr & 0x01) << 8;
  let aboveUla;
  if (forceTop) aboveUla = true;
  else if (tiles512) aboveUla = false;
  else aboveUla = (attr & 0x01) === 0;

  const definitionsBase = (nextRegs[0x6f] & 0x3f) << 8;
  const definitionsBank7 = (nextRegs[0x6f] & 0x80) !== 0;

  if (textMode) {
    const tileAddress = definitionsBase + tileNumber * 8 + pixelY;
    const bitmap = readTilemapMemory(machine, definitionsBank7, tileAddress);
    const pixelBit = (bitmap >> (7 - pixelX)) & 1;
    const index = ((attr & 0xfe) | pixelBit) & 0xff;
    const colour = tilemapPaletteColour(machine, paletteSecondary, index);
    if (isTransparentColour(colour, nextRegs)) return null;
    return { colour, aboveUla };
  }

  let x = (attr & 0x08) !== 0 ? 7 - pixelX : pixelX;
  let y = (attr & 0x04) !== 0 ? 7 - pixelY : pixelY;
  let u;
  let v;
  if ((attr & 0x02) !== 0) {
    u = y;
    v = 7 - x;
  } else {
    u = x;
    v = y;
  }
  const tileAddress = definitionsBase + tileNumber * 32 + v * 4 + (u >> 1);
  const defByte = readTilemapMemory(machine, definitionsBank7, tileAddress);
  const pixel = (u & 1) === 0 ? defByte >> 4 : defByte & 0x0f;
  if (pixel === (nextRegs[0x4c] & 0x0f)) return null;
  const paletteOffset = (attr >> 4) & 0x0f;
  const index = (paletteOffset << 4) | pixel;
  const colour = tilemapPaletteColour(machine, paletteSecondary, index);
  return { colour, aboveUla };
}
