import type { NextMachine } from "../next.mjs";
export interface NextCopperState {
  memory: Uint8Array;
  addr: number;
  mode: number;
  cpc: number;
  pendingHigh: number;
  time: number;
  running: boolean;
}
export function createCopperState(): NextCopperState;
export function resetCopperState(copper: NextCopperState): void;
export function readCopperReg(copper: NextCopperState, reg: number): number | undefined;
export function copperWaitTime(video: { videoDots: number; lineOffset: number }, lineValue: number, h: number, atDots?: number): number;
export function runCopperUntil(machine: NextMachine, targetDots: number): void;
export function writeCopperReg(machine: NextMachine, reg: number, value: number): boolean;
