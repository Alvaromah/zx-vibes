import type { NextMachine } from "../next.mjs";
export function applyAudioControl(machine: Pick<NextMachine, "nextRegs" | "audio">, reg: number, value: number): boolean;
export function audioResetRegDefaults(nextRegs: Uint8Array): void;
