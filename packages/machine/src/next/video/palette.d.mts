export interface NextClipWindow {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
  index: number;
}
export interface NextVideoState {
  palettes: Uint16Array;
  paletteIndex: number;
  palettePending: boolean;
  paletteFirst: number;
  paletteLast8: number;
  paletteLastSecond: number;
  clips: [NextClipWindow, NextClipWindow, NextClipWindow, NextClipWindow];
}
export const NEXT_PALETTE_ENTRIES: number;
export const NEXT_PALETTE_BANKS: number;
export const NEXT_PALETTE_PRIORITY: number;
export const NEXT_PALETTE_COLOUR_MASK: number;
export const NEXT_DEFAULT_ULA_PALETTE: readonly number[];
export function paletteFrom8(value: number): number;
export function paletteRgb9(colour9: number): [number, number, number];
export function paletteRgb8(value: number): [number, number, number];
export function paletteEntryColour(entry: number): number;
export function paletteEntryPriority(entry: number): boolean;
export function isTransparentColour(colour9: number, nextRegs: Uint8Array): boolean;
export function createVideoState(): NextVideoState;
export function resetVideoState(video: NextVideoState): void;
export function seedDefaultPalettes(video: NextVideoState): void;
export function resetClipWindows(video: NextVideoState): void;
export function selectedPaletteBank(nextRegs: Uint8Array): number;
export function activePaletteBank(nextRegs: Uint8Array, layer: "ula" | "layer2" | "sprites" | "tilemap"): number;
export function paletteEntryFromBank(video: NextVideoState, bank: number, index: number): number;
export function paletteEntry(video: NextVideoState, nextRegs: Uint8Array, layer: "ula" | "layer2" | "sprites" | "tilemap", index: number): number;
export function writePalette8(video: NextVideoState, nextRegs: Uint8Array, value: number): void;
export function writePalette9Byte(video: NextVideoState, nextRegs: Uint8Array, value: number): void;
export function resetPalettePair(video: NextVideoState): void;
export function fallbackColour9(nextRegs: Uint8Array): number;
export function ulaPaletteIndexColour(video: NextVideoState, nextRegs: Uint8Array, index: number): number;
