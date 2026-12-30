import type { NextMachine } from "../next.mjs";
import type { AyState } from "./ay.mjs";
import type { DacState } from "./dac.mjs";
import type { NextAudioLevels } from "./mixer.mjs";
export const AUDIO_MASTER_HZ: number;
export const AUDIO_SILENT_SUM: number;
export interface NextAudioEvent {
  master: number;
  type: "ayAddr" | "ayData" | "dacPort" | "dacReg" | "control" | "beep";
  value?: number;
  port?: number;
  reg?: number;
  bits?: number;
}
export interface NextAudioState {
  ay: AyState;
  dac: DacState;
  beepBits: number;
  lastMaster: number;
  events: NextAudioEvent[];
  recording: boolean;
  capture: unknown;
  captureStartMaster: number;
  overrideMaster: number | null;
}
export function createAudioState(): NextAudioState;
export function resetAudioState(audio: NextAudioState): void;
export function currentAudioMaster(machine: NextMachine): number;
export function syncAudio(machine: NextMachine): void;
export function recordAudioEvent(machine: NextMachine, event: Omit<NextAudioEvent, "master">): void;
export function beginAudioCapture(machine: NextMachine): void;
export function endAudioCapture(machine: NextMachine): void;
export function nextAudioLevels(machine: NextMachine): NextAudioLevels;
export function renderNextAudioCapturePcm(machine: NextMachine, sampleRate?: number): Int16Array;
