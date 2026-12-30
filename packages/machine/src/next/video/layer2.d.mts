import type { NextMachine } from "../next.mjs";
export interface Layer2PixelSample {
  colour: number;
  priority: boolean;
}
export function layer2Visible(nextRegs: Uint8Array): boolean;
export function layer2Mode(nextRegs: Uint8Array): number;
export function layer2ScrollX(nextRegs: Uint8Array): number;
export function sampleLayer2Pixel(machine: NextMachine, globalX: number, globalY: number, half?: number): Layer2PixelSample | null;
