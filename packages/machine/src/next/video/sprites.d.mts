import type { NextMachine } from "../next.mjs";
export interface NextSpriteState {
  attributes: Uint8Array;
  patterns: Uint8Array;
  nextRegIndex: number;
  portSpriteIndex: number;
  portAttrByte: number;
  portPatternSlot: number;
  portPatternHalf: number;
  portPatternByte: number;
  status: number;
}
export interface ResolvedSprite {
  relative: boolean;
  visible: boolean;
  x: number;
  y: number;
  paletteOffset: number;
  xmirror: number;
  ymirror: number;
  rotate: number;
  xscale: number;
  yscale: number;
  h4: boolean;
  n6: number;
  patternSlot: number;
  anchorT: number;
}
export interface SpritePixelSample {
  colour: number;
  index: number;
}
export const SPRITE_COUNT: number;
export const SPRITE_ATTR_COUNT: number;
export const SPRITE_PATTERN_SIZE: number;
export const SPRITE_STATUS_COLLISION: number;
export const SPRITE_STATUS_MAX: number;
export function createSpriteState(): NextSpriteState;
export function resetSpriteState(sprites: NextSpriteState): void;
export function readSpriteAttribute(sprites: NextSpriteState, index: number, byteIndex: number): number;
export function writeSpriteAttribute(sprites: NextSpriteState, index: number, byteIndex: number, value: number): void;
export function selectSpriteSlot(machine: NextMachine, value: number): void;
export function readSpriteStatus(sprites: NextSpriteState): number;
export function uploadSpriteAttributeByte(machine: NextMachine, value: number): void;
export function uploadSpritePatternByte(machine: NextMachine, value: number): void;
export function selectSpriteNextReg(machine: NextMachine, value: number): void;
export function writeSpriteNextRegAttribute(machine: NextMachine, byteIndex: number, value: number, increment: boolean): void;
export function resolveSprites(machine: NextMachine): (ResolvedSprite | null)[];
export function spritePixelVisible(machine: NextMachine, gx: number, gy: number): boolean;
export function spritePatternPixel(machine: NextMachine, d: ResolvedSprite, u: number, v: number): number;
export function sampleResolvedSprite(machine: NextMachine, d: ResolvedSprite | null, gx: number, gy: number): number;
export function spritesOnLine(resolved: (ResolvedSprite | null)[], gy: number): number[];
export function sampleSpritesPixel(
  machine: NextMachine,
  gx: number,
  gy: number,
  options?: { resolved?: (ResolvedSprite | null)[]; active?: number[]; trackStatus?: boolean },
): SpritePixelSample | null;
