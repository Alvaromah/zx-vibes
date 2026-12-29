import type { NextMachine } from "../next.mjs";
export function ulaScreenBank(nextRegs: Uint8Array): number;
export function readUlaImage(machine: NextMachine): Uint8Array;
export function ulaClipContains(video: { clips: { x1: number; x2: number; y1: number; y2: number }[] }, x: number, y: number): boolean;
export function renderUlaPixel(machine: NextMachine, x: number, y: number, frame?: number, half?: number, ignoreDisable?: boolean): number | null;
export function sampleLoresPixel(machine: NextMachine, x: number, y: number): number | null;
export function ulaBorderColour9(machine: NextMachine, colour?: number): number;
