import type { NextMachine } from "./next.mjs";
export const NEXTREG_SELECT_PORT: number;
export const NEXTREG_ACCESS_PORT: number;
export const NEXTREG_TURBO: number;
export const NEXT_SPEED_MULTIPLIERS: readonly number[];
export function resetNextRegs(nextRegs: Uint8Array): void;
export function nextSpeedMultiplier(nextRegs: Uint8Array): number;
export function readNextReg(machine: NextMachine, reg: number): number;
export function writeNextReg(machine: NextMachine, reg: number, value: number): void;
