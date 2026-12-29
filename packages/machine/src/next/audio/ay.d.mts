import type { NextMachine } from "../next.mjs";
export interface AyChipState {
  regs: Uint8Array;
  addr: number;
  toneCount: Int32Array;
  toneOutput: Uint8Array;
  noiseDiv: number;
  noiseCount: number;
  noiseLfsr: number;
  noiseOutput: number;
  envCount: number;
  envLevel: number;
  envDir: number;
  envHolding: boolean;
  envStarted: boolean;
}
export interface AyState {
  chips: AyChipState[];
  selected: number;
  pans: [number, number, number];
  ticks: number;
}
export const AY_CHIP_COUNT: number;
export const AY_TICK_MASTER_CYCLES: number;
export const AY_VOLUME_TABLE_YM: readonly number[];
export const AY_VOLUME_TABLE_AY: readonly number[];
export function createAyChipState(): AyChipState;
export function resetAyChip(chip: AyChipState): void;
export function createAyState(): AyState;
export function resetAyState(ay: AyState, keepTicks?: boolean): void;
export function advanceAyToMaster(ay: AyState, targetMaster: number): void;
export function ayChipOutputs(chip: AyChipState, ayMode: boolean): [number, number, number];
export function mixAy(ayState: AyState, nextRegs: Uint8Array): { left: number; right: number };
export function writeAyAddressPort(machine: NextMachine, value: number): void;
export function writeAyDataPort(machine: NextMachine, value: number): void;
export function readAyAddressPort(machine: NextMachine): number;
export function readAyInfoPort(machine: NextMachine): number;
