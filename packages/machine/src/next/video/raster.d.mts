import type { NextMachine } from "../next.mjs";
export interface RasterPosition {
  frameIndex: number;
  frameLine: number;
  dot: number;
  lineNumber: number;
}
export const NEXT_FRAME_LINES: number;
export const NEXT_LINE_DOTS: number;
export const NEXT_FRAME_DOTS: number;
export const NEXT_LINE_BASE_T: number;
export const NEXT_FRAME_BASE_T: number;
export const NEXT_DISPLAY_START_LINE: number;
export const NEXT_WIDE_START_LINE: number;
export const NEXT_DISPLAY_LINES: number;
export const NEXT_LINE_INTERRUPT_WINDOW_BASE_T: number;
export function rasterLineOffset(nextRegs: Uint8Array): number;
export function lineNumberForFrameLine(frameLine: number, offset: number): number;
export function frameLineForLineNumber(lineNumber: number, offset: number): number;
export function rasterPosition(video: { videoDots: number; lineOffset: number }, videoDots?: number): RasterPosition;
export function activeVideoLine(machine: NextMachine): number;
export function frameInterruptWindowActive(machine: NextMachine, t: number, multiplier: number): boolean;
export function lineInterruptWindowActive(machine: NextMachine, t: number, multiplier: number): boolean;
export function nextInterruptActive(machine: NextMachine, t: number, multiplier: number): boolean;
export function captureLineSnapshot(machine: NextMachine, outputLine: number): void;
export function hasRasterSnapshots(video: NextMachine["video"]): boolean;
