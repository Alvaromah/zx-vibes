// Live NextReg handlers for audio registers (M5, ADR-0037): 0x06, 0x08, 0x09,
// 0x2C-0x2E (DAC mirrors) and 0x82-0x85 (port decoding enables).
import { applyAudioControl, audioResetRegDefaults } from "./control.mjs";
import { recordAudioEvent, syncAudio } from "./state.mjs";

const AUDIO_REGS = new Set([0x06, 0x08, 0x09, 0x2c, 0x2d, 0x2e, 0x82, 0x83, 0x84, 0x85]);

export function writeAudioReg(machine, reg, value) {
  if (!AUDIO_REGS.has(reg)) return false;
  const v = value & 0xff;
  syncAudio(machine);
  recordAudioEvent(machine, { type: "control", reg, value: v });
  applyAudioControl(machine, reg, v);
  return true;
}

export { applyAudioControl, audioResetRegDefaults };
