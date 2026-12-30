import type { NextMachine } from "../next.mjs";
export interface TilemapPixelSample {
  colour: number;
  aboveUla: boolean;
}
export function readTilemapMemory(machine: NextMachine, bank7: boolean, offset: number): number;
export function tilemapEnabled(nextRegs: Uint8Array): boolean;
export function sampleTilemapPixel(machine: NextMachine, globalX: number, globalY: number, half?: number): TilemapPixelSample | null;
