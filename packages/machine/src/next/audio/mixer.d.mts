import type { NextMachine } from "../next.mjs";
export const AUDIO_PI_REST: number;
export const AUDIO_SILENT_SUM: number;
export interface NextAudioLevels {
  left: number;
  right: number;
  ear: number;
  mic: number;
  ay: { left: number; right: number };
  dac: { left: number; right: number };
  pi: number;
}
export function mixNextAudioLevels(machine: NextMachine): NextAudioLevels;
export function audioSumToPcm(sum: number): number;
