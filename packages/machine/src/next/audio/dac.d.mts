import type { NextMachine } from "../next.mjs";
export interface DacState {
  channels: Uint8Array;
}
export function createDacState(): DacState;
export function resetDacState(dac: DacState): void;
export function dacEnabled(nextRegs: Uint8Array): boolean;
export function writeDacNextReg(machine: NextMachine, reg: number, value: number): boolean;
export function writeDacPort(machine: NextMachine, port: number, value: number): boolean;
export function mixDac(dacState: DacState): { left: number; right: number };
