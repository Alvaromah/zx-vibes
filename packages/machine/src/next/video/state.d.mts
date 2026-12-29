import type { NextVideoState } from "./palette.mjs";
export interface NextVideoStateM4 extends NextVideoState {
  sprites: import("./sprites.mjs").NextSpriteState;
  copper: import("./copper.mjs").NextCopperState;
  videoDots: number;
  lineOffset: number;
  lineOffsetPending: number;
  timexInterruptDisable: boolean;
  rasterLines: {
    valid: boolean;
    nextRegs: Uint8Array;
    palettes: Uint16Array;
    spriteAttributes: Uint8Array;
    clips: Uint8Array;
    border: number;
  }[] | null;
}
export function createNextVideoState(): NextVideoStateM4;
export function resetNextVideoState(video: NextVideoStateM4): void;
