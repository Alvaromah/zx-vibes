// M5 audio NextReg side effects shared by live writes and capture replay.
import { resetAyState } from "./ay.mjs";
import { writeDacNextReg } from "./dac.mjs";

export function applyAudioControl(machine, reg, value) {
  const v = value & 0xff;
  const nextRegs = machine.nextRegs;
  const audio = machine.audio;
  if (reg === 0x06) {
    const oldMode = nextRegs[0x06] & 0x03;
    nextRegs[0x06] = v;
    const newMode = v & 0x03;
    if (newMode === 3 || oldMode === 3) resetAyState(audio.ay, true);
    return true;
  }
  if (reg === 0x08) {
    const wasEnabled = (nextRegs[0x08] & 0x08) !== 0;
    nextRegs[0x08] = v;
    const enabled = (v & 0x08) !== 0;
    if (!enabled || !wasEnabled) audio.dac.channels.fill(0x80);
    return true;
  }
  if (reg === 0x09 || reg === 0x82 || reg === 0x83 || reg === 0x84 || reg === 0x85) {
    nextRegs[reg] = v;
    return true;
  }
  if (reg === 0x2c || reg === 0x2d || reg === 0x2e) {
    nextRegs[reg] = v;
    writeDacNextReg(machine, reg, v);
    return true;
  }
  return false;
}

export function audioResetRegDefaults(nextRegs) {
  nextRegs[0x06] = 0x00; // audio chip mode YM2149
  nextRegs[0x08] = 0x10; // internal speaker enabled, TurboSound/DACs off, ABC stereo
  nextRegs[0x09] = 0x00;
  nextRegs[0x2c] = 0x80;
  nextRegs[0x2d] = 0x80;
  nextRegs[0x2e] = 0x80;
  nextRegs[0x82] = 0xff;
  nextRegs[0x83] = 0xff;
  nextRegs[0x84] = 0xff;
  nextRegs[0x85] = 0x7f;
}
