// Next audio state, event log and deterministic capture (M5, ADR-0037).
import {
  advanceAyToMaster,
  createAyState,
  resetAyState,
  writeAyAddressPort,
  writeAyDataPort,
} from "./ay.mjs";
import { createDacState, resetDacState, writeDacPort, writeDacNextReg } from "./dac.mjs";
import { mixNextAudioLevels, audioSumToPcm } from "./mixer.mjs";
import { applyAudioControl } from "./control.mjs";

export const AUDIO_MASTER_HZ = 28_000_000;
export const AUDIO_SILENT_SUM = 1536;

export function createAudioState() {
  return {
    ay: createAyState(),
    dac: createDacState(),
    beepBits: 0, // port 0xFE bits 3 (MIC) and 4 (EAR)
    lastMaster: 0,
    events: [],
    recording: false,
    capture: null,
    captureStartMaster: 0,
    overrideMaster: null,
  };
}

export function resetAudioState(audio) {
  resetAyState(audio.ay);
  resetDacState(audio.dac);
  audio.beepBits = 0;
  audio.lastMaster = 0;
  audio.events = [];
  audio.recording = false;
  audio.capture = null;
  audio.captureStartMaster = 0;
  audio.overrideMaster = null;
}

/** Current 28 MHz master-cycle time derived from the video beam. */
export function currentAudioMaster(machine) {
  const dots = machine?.video?.videoDots ?? 0;
  return Math.floor(dots * 4 + 1e-9);
}

/** Advance the AY generators to the current machine time. */
export function syncAudio(machine) {
  const audio = machine.audio;
  if (!audio) return;
  const target = currentAudioMaster(machine);
  advanceAyToMaster(audio.ay, target);
  audio.lastMaster = target;
}

/** Record a replayable audio event at the current (or overridden) master time. */
export function recordAudioEvent(machine, event) {
  const audio = machine.audio;
  if (!audio || !audio.recording) return;
  const master =
    audio.overrideMaster !== null ? audio.overrideMaster : currentAudioMaster(machine);
  audio.events.push({ master, ...event });
}

function cloneAy(ay) {
  return {
    chips: ay.chips.map((chip) => ({
      regs: new Uint8Array(chip.regs),
      addr: chip.addr,
      toneCount: new Int32Array(chip.toneCount),
      toneOutput: new Uint8Array(chip.toneOutput),
      noiseDiv: chip.noiseDiv,
      noiseCount: chip.noiseCount,
      noiseLfsr: chip.noiseLfsr,
      noiseOutput: chip.noiseOutput,
      envCount: chip.envCount,
      envLevel: chip.envLevel,
      envDir: chip.envDir,
      envHolding: chip.envHolding,
      envStarted: chip.envStarted,
    })),
    selected: ay.selected,
    pans: [...ay.pans],
    ticks: ay.ticks,
  };
}

function cloneCaptureState(machine) {
  const audio = machine.audio;
  return {
    ay: cloneAy(audio.ay),
    dac: { channels: new Uint8Array(audio.dac.channels) },
    beepBits: audio.beepBits,
    nextRegs: new Uint8Array(machine.nextRegs),
  };
}

/** Start recording a deterministic stereo capture from the current audio state. */
export function beginAudioCapture(machine) {
  const audio = machine.audio;
  syncAudio(machine);
  audio.capture = cloneCaptureState(machine);
  audio.captureStartMaster = currentAudioMaster(machine);
  audio.events = [];
  audio.recording = true;
}

/** Stop recording without discarding the capture. */
export function endAudioCapture(machine) {
  if (machine.audio) machine.audio.recording = false;
}

/** Instantaneous mixer levels at the current machine time (for inspection/tests). */
export function nextAudioLevels(machine) {
  syncAudio(machine);
  return mixNextAudioLevels(machine);
}

/**
 * Render the audio captured since `beginAudioCapture` to interleaved stereo
 * 16-bit PCM at `sampleRate` Hz, using a global sample grid over the 28 MHz
 * master clock (fractional-exact duration floor(durationMaster*R/28MHz)).
 * Events are replayed at their master timestamps from the capture snapshot.
 */
export function renderNextAudioCapturePcm(machine, sampleRate = 44100) {
  const audio = machine.audio;
  if (!audio?.capture) return new Int16Array(0);
  const startMaster = audio.captureStartMaster;
  const endMaster = currentAudioMaster(machine);
  const durationMaster = Math.max(0, endMaster - startMaster);
  const sampleCount = Math.floor((durationMaster * sampleRate) / AUDIO_MASTER_HZ);
  const pcm = new Int16Array(sampleCount * 2);
  const state = {
    ay: cloneAy(audio.capture.ay),
    dac: { channels: new Uint8Array(audio.capture.dac.channels) },
    beepBits: audio.capture.beepBits,
    nextRegs: new Uint8Array(audio.capture.nextRegs),
  };
  const replayMachine = {
    nextRegs: state.nextRegs,
    audio: { ay: state.ay, dac: state.dac, beepBits: state.beepBits },
  };
  const events = audio.events
    .map((event, index) => ({ event, index }))
    .sort((a, b) => a.event.master - b.event.master || a.index - b.index)
    .map((item) => item.event);
  let eventIndex = 0;
  const replayEvent = (event) => {
    advanceAyToMaster(state.ay, event.master);
    if (event.type === "ayAddr") {
      writeAyAddressPort(replayMachine, event.value);
    } else if (event.type === "ayData") {
      writeAyDataPort(replayMachine, event.value);
    } else if (event.type === "dacPort") {
      writeDacPort(replayMachine, event.port, event.value);
    } else if (event.type === "dacReg") {
      state.nextRegs[event.reg] = event.value & 0xff;
      writeDacNextReg(replayMachine, event.reg, event.value);
    } else if (event.type === "control") {
      applyAudioControl(replayMachine, event.reg, event.value);
    } else if (event.type === "beep") {
      state.beepBits = event.bits & 0x18;
      replayMachine.audio.beepBits = state.beepBits;
    }
  };
  for (let k = 0; k < sampleCount; k += 1) {
    const sampleMaster = startMaster + Math.floor((k * AUDIO_MASTER_HZ) / sampleRate);
    while (eventIndex < events.length && events[eventIndex].master <= sampleMaster) {
      replayEvent(events[eventIndex]);
      eventIndex += 1;
    }
    advanceAyToMaster(state.ay, sampleMaster);
    replayMachine.audio.beepBits = state.beepBits;
    const levels = mixNextAudioLevels(replayMachine);
    pcm[k * 2] = audioSumToPcm(levels.left);
    pcm[k * 2 + 1] = audioSumToPcm(levels.right);
  }
  return pcm;
}
