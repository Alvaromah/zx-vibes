import type { NextMachine } from "../next.mjs";
export function readAudioPort(machine: NextMachine, port: number): number | undefined;
export function writeAudioPort(machine: NextMachine, port: number, value: number): boolean;
export function writeBeeperBits(machine: NextMachine, value: number): void;
