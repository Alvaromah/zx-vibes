// ZX Spectrum Next palettes (M3, dna/domain/next-video.md, ADR-0035).
//
// Eight hardware palettes (ULA 1st/2nd, Layer 2 1st/2nd, Sprites 1st/2nd,
// Tilemap 1st/2nd), each 256 entries. An entry is a 9-bit RRRGGGBBB colour in bits
// 0..8 plus the Layer 2 priority flag in bit 9. Register protocol and default
// palettes follow the SpecNext Wiki (Palettes / NextReg 0x40-0x44) and the
// nexload/NextZXOS defaults.

export const NEXT_PALETTE_ENTRIES = 256;
export const NEXT_PALETTE_BANKS = 8;
export const NEXT_PALETTE_PRIORITY = 0x200;
export const NEXT_PALETTE_COLOUR_MASK = 0x1ff;

// nexload.asm DefaultPalette (also NextZXOS enNextZX.rom 0x1626): 16 RRRGGGBB bytes.
// Entry 11 is 0xE7 (not 0xE3) because 0xE3 selects the transparency colour.
export const NEXT_DEFAULT_ULA_PALETTE = Object.freeze([
  0x00, 0x02, 0xa0, 0xa2, 0x14, 0x16, 0xb4, 0xb6,
  0x00, 0x03, 0xe0, 0xe7, 0x1c, 0x1f, 0xfc, 0xff,
]);

// Palette bank codes as encoded in NextReg 0x43 bits 6-4.
export const NEXT_PALETTE_BANK_ULA1 = 0;
export const NEXT_PALETTE_BANK_LAYER2_1 = 1;
export const NEXT_PALETTE_BANK_SPRITES1 = 2;
export const NEXT_PALETTE_BANK_TILEMAP1 = 3;
export const NEXT_PALETTE_BANK_ULA2 = 4;
export const NEXT_PALETTE_BANK_LAYER2_2 = 5;
export const NEXT_PALETTE_BANK_SPRITES2 = 6;
export const NEXT_PALETTE_BANK_TILEMAP2 = 7;

const DEFAULT_CLIP_COORDS = Object.freeze([
  // Layer 2, Sprites, ULA (0,255,0,191); Tilemap (0,159,0,255).
  Object.freeze([0, 255, 0, 191]),
  Object.freeze([0, 255, 0, 191]),
  Object.freeze([0, 255, 0, 191]),
  Object.freeze([0, 159, 0, 255]),
]);

/** Expand an 8-bit RRRGGGBB colour to 9-bit RRRGGGBBB (blue LSB = OR of two blue bits). */
export function paletteFrom8(value) {
  const v = value & 0xff;
  const red = (v >> 5) & 0x07;
  const green = (v >> 2) & 0x07;
  const blue2 = v & 0x03;
  const blue3 = (blue2 << 1) | ((blue2 >> 1) | (blue2 & 1));
  return (red << 6) | (green << 3) | blue3;
}

/** Expand 9-bit RRRGGGBBB to an 8-bit-per-channel RGB triple (linear 3→8 scaling). */
export function paletteRgb9(colour9) {
  const c = colour9 & NEXT_PALETTE_COLOUR_MASK;
  const r = (c >> 6) & 0x07;
  const g = (c >> 3) & 0x07;
  const b = c & 0x07;
  return [
    Math.round((r * 255) / 7),
    Math.round((g * 255) / 7),
    Math.round((b * 255) / 7),
  ];
}

/** Expand 8-bit RRRGGGBB to an 8-bit-per-channel RGB triple. */
export function paletteRgb8(value) {
  return paletteRgb9(paletteFrom8(value));
}

/** palette entry → 9-bit colour. */
export function paletteEntryColour(entry) {
  return entry & NEXT_PALETTE_COLOUR_MASK;
}

/** palette entry → Layer 2 priority-colour flag. */
export function paletteEntryPriority(entry) {
  return (entry & NEXT_PALETTE_PRIORITY) !== 0;
}

/** Whether a 9-bit colour matches the global transparent colour (NextReg 0x14 MSBs). */
export function isTransparentColour(colour9, nextRegs) {
  return ((colour9 & NEXT_PALETTE_COLOUR_MASK) >> 1) === (nextRegs[0x14] & 0xff);
}

/** Create the mutable Next video state (palette RAM, indices, clip windows). */
export function createVideoState() {
  const video = {
    palettes: new Uint16Array(NEXT_PALETTE_BANKS * NEXT_PALETTE_ENTRIES),
    paletteIndex: 0,
    palettePending: false,
    paletteFirst: 0,
    paletteLast8: 0,
    paletteLastSecond: 0,
    clips: [
      { x1: 0, x2: 255, y1: 0, y2: 191, index: 0 },
      { x1: 0, x2: 255, y1: 0, y2: 191, index: 0 },
      { x1: 0, x2: 255, y1: 0, y2: 191, index: 0 },
      { x1: 0, x2: 159, y1: 0, y2: 255, index: 0 },
    ],
  };
  resetVideoState(video);
  return video;
}

/** Reset palette RAM/indices and clip windows to the direct-boot defaults. */
export function resetVideoState(video) {
  video.palettes.fill(0);
  video.paletteIndex = 0;
  video.palettePending = false;
  video.paletteFirst = 0;
  video.paletteLast8 = 0;
  video.paletteLastSecond = 0;
  seedDefaultPalettes(video);
  resetClipWindows(video);
}

/** Seed the direct-boot/nexload default palettes (ULA 1st, Layer 2 1st, Sprites 1st). */
export function seedDefaultPalettes(video) {
  const p = video.palettes;
  for (let i = 0; i < NEXT_PALETTE_ENTRIES; i += 1) {
    p[NEXT_PALETTE_BANK_ULA1 * NEXT_PALETTE_ENTRIES + i] = paletteFrom8(
      NEXT_DEFAULT_ULA_PALETTE[i & 15],
    );
    const identity = paletteFrom8(i);
    p[NEXT_PALETTE_BANK_LAYER2_1 * NEXT_PALETTE_ENTRIES + i] = identity;
    p[NEXT_PALETTE_BANK_SPRITES1 * NEXT_PALETTE_ENTRIES + i] = identity;
  }
}

/** Reset all four clip windows to their hardware defaults and coordinate pointers to 0. */
export function resetClipWindows(video) {
  for (let i = 0; i < video.clips.length; i += 1) {
    const [x1, x2, y1, y2] = DEFAULT_CLIP_COORDS[i];
    const clip = video.clips[i];
    clip.x1 = x1;
    clip.x2 = x2;
    clip.y1 = y1;
    clip.y2 = y2;
    clip.index = 0;
  }
}

/** Palette bank used for palette writes/reads, from NextReg 0x43 bits 6-4. */
export function selectedPaletteBank(nextRegs) {
  return (nextRegs[0x43] >> 4) & 0x07;
}

/** Active palette bank for a display layer (ULA/Layer2/Sprites/Tilemap). */
export function activePaletteBank(nextRegs, layer) {
  const control = nextRegs[0x43];
  if (layer === "ula") return (control & 0x02) !== 0 ? NEXT_PALETTE_BANK_ULA2 : NEXT_PALETTE_BANK_ULA1;
  if (layer === "layer2") {
    return (control & 0x04) !== 0
      ? NEXT_PALETTE_BANK_LAYER2_2
      : NEXT_PALETTE_BANK_LAYER2_1;
  }
  if (layer === "sprites") {
    return (control & 0x08) !== 0
      ? NEXT_PALETTE_BANK_SPRITES2
      : NEXT_PALETTE_BANK_SPRITES1;
  }
  return NEXT_PALETTE_BANK_TILEMAP1;
}

/** Read one palette entry from an explicit palette bank (0..7). */
export function paletteEntryFromBank(video, bank, index) {
  return video.palettes[(bank & 0x07) * NEXT_PALETTE_ENTRIES + (index & 0xff)] ?? 0;
}

/** Read one display palette entry (raw 9-bit colour | priority bit). */
export function paletteEntry(video, nextRegs, layer, index) {
  const bank = activePaletteBank(nextRegs, layer);
  return paletteEntryFromBank(video, bank, index);
}

function writePaletteEntry(video, nextRegs, entry) {
  const bank = selectedPaletteBank(nextRegs);
  const index = video.paletteIndex & 0xff;
  video.palettes[bank * NEXT_PALETTE_ENTRIES + index] = entry;
  if ((nextRegs[0x43] & 0x80) === 0) {
    video.paletteIndex = (video.paletteIndex + 1) & 0xff;
    nextRegs[0x40] = video.paletteIndex;
  }
}

/** Write an 8-bit RRRGGGBB colour to the selected palette entry (no priority bit). */
export function writePalette8(video, nextRegs, value) {
  const v = value & 0xff;
  video.palettePending = false;
  video.paletteLast8 = v;
  writePaletteEntry(video, nextRegs, paletteFrom8(v));
}

/** Write a 9-bit colour pair (RRRGGGBB, then P000000B) to the selected palette entry. */
export function writePalette9Byte(video, nextRegs, value) {
  const v = value & 0xff;
  if (!video.palettePending) {
    video.paletteFirst = v;
    video.palettePending = true;
    return;
  }
  const high = video.paletteFirst;
  const red = (high >> 5) & 0x07;
  const green = (high >> 2) & 0x07;
  const blue = ((high & 0x03) << 1) | (v & 0x01);
  const colour9 = (red << 6) | (green << 3) | blue;
  const priority = (v & 0x80) !== 0 ? NEXT_PALETTE_PRIORITY : 0;
  video.palettePending = false;
  video.paletteLastSecond = v;
  video.paletteLast8 = high;
  writePaletteEntry(video, nextRegs, colour9 | priority);
}

/** Reset the 9-bit two-write protocol (0x40/0x41/0x43 writes do this). */
export function resetPalettePair(video) {
  video.palettePending = false;
}

/** 0x4A fallback colour as 9-bit RGB. */
export function fallbackColour9(nextRegs) {
  return paletteFrom8(nextRegs[0x4a] & 0xff);
}

/** Whether ULA standard palettes use the second bank (NextReg 0x43 bit 1). */
export function ulaPaletteIndexColour(video, nextRegs, index) {
  return paletteEntryColour(paletteEntry(video, nextRegs, "ula", index));
}
