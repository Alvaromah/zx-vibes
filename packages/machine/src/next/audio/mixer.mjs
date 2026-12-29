// Next audio mixer (M5, ADR-0037): 13-bit per-side sum of EAR 512, MIC 128,
// AY (0..2295), DACs (0..2040 = (A+B or C+D)*4) and the Pi rest 512. Silent sum
// is 1536. PCM policy: (sum - 1536) * 4 clamped to signed 16-bit.
import { mixAy } from "./ay.mjs";
import { mixDac } from "./dac.mjs";

export const AUDIO_PI_REST = 512;
export const AUDIO_SILENT_SUM = 1536;

export function mixNextAudioLevels(machine) {
  const nextRegs = machine.nextRegs;
  const audio = machine.audio;
  const bits = audio.beepBits & 0x18;
  const earBit = (bits & 0x10) !== 0 ? 1 : 0;
  const micBit = (bits & 0x08) !== 0 ? 1 : 0;
  const issue2 = (nextRegs[0x08] & 0x01) !== 0;
  const speakerExclusive =
    (nextRegs[0x06] & 0x40) !== 0 && (nextRegs[0x08] & 0x10) !== 0;
  const ear = speakerExclusive ? 0 : earBit * 512;
  const mic = speakerExclusive ? 0 : issue2 ? 0 : micBit * 128;
  const ay = mixAy(audio.ay, nextRegs);
  const dac = mixDac(audio.dac);
  return {
    left: ear + mic + ay.left + dac.left + AUDIO_PI_REST,
    right: ear + mic + ay.right + dac.right + AUDIO_PI_REST,
    ear,
    mic,
    ay,
    dac,
    pi: AUDIO_PI_REST,
  };
}

/** Deterministic mixer sum -> signed 16-bit PCM sample. */
export function audioSumToPcm(sum) {
  const raw = Math.round((sum - AUDIO_SILENT_SUM) * 4);
  if (raw < -32768) return -32768;
  if (raw > 32767) return 32767;
  return raw;
}
