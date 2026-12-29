import type { NextMachine } from "../next.mjs";
export const NEXT_FRAME_WIDTH: number;
export const NEXT_FRAME_HEIGHT: number;
export const NEXT_FRAME_SIZE: number;
export interface NextRgbaImage {
  width: number;
  height: number;
  data: Uint8Array;
}
export function renderNextFrame(machine: NextMachine, options?: { frame?: number }): NextRgbaImage;
export function nextBorderRgb(machine: NextMachine, colour?: number): [number, number, number];
