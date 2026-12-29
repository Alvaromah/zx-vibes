// Live I/O port handlers for Next audio (M5, ADR-0037): AY ports
// 0xFFFD/0xBFFD/0xBFF5, DAC card ports via low-byte decode, port-FE beeper bits.
import {
  readAyAddressPort,
  readAyInfoPort,
  writeAyAddressPort,
  writeAyDataPort,
} from "./ay.mjs";
import { writeDacPort } from "./dac.mjs";
import { recordAudioEvent, syncAudio } from "./state.mjs";

export function readAudioPort(machine, port) {
  const p = port & 0xffff;
  const enables = machine.nextRegs[0x84] & 0xff;
  if (p === 0xfffd) {
    if ((enables & 0x01) === 0) return undefined;
    syncAudio(machine);
    return readAyAddressPort(machine);
  }
  if (p === 0xbff5) {
    if ((enables & 0x01) === 0) return undefined;
    syncAudio(machine);
    return readAyInfoPort(machine);
  }
  return undefined;
}

export function writeAudioPort(machine, port, value) {
  const p = port & 0xffff;
  const v = value & 0xff;
  const enables = machine.nextRegs[0x84] & 0xff;
  if (p === 0xfffd) {
    if ((enables & 0x01) === 0) return false;
    syncAudio(machine);
    recordAudioEvent(machine, { type: "ayAddr", value: v });
    writeAyAddressPort(machine, v);
    return true;
  }
  if (p === 0xbffd) {
    if ((enables & 0x01) === 0) return false;
    syncAudio(machine);
    recordAudioEvent(machine, { type: "ayData", value: v });
    writeAyDataPort(machine, v);
    return true;
  }
  const low = p & 0xff;
  if (
    low === 0x0f ||
    low === 0x1f ||
    low === 0x3f ||
    low === 0x4f ||
    low === 0x5f ||
    low === 0xf1 ||
    low === 0xf3 ||
    low === 0xf9 ||
    low === 0xfb ||
    low === 0xb3 ||
    low === 0xdf
  ) {
    // Only consume when at least one enabled card maps this port.
    const handled = writeDacPort(machine, p, v);
    if (handled) {
      syncAudio(machine);
      recordAudioEvent(machine, { type: "dacPort", port: p, value: v });
      return true;
    }
  }
  return false;
}

/** Even-port 0xFE write: track EAR/MIC bits for the Next mixer and events. */
export function writeBeeperBits(machine, value) {
  const bits = value & 0x18;
  if (bits === (machine.audio.beepBits & 0x18)) return;
  machine.audio.beepBits = bits;
  recordAudioEvent(machine, { type: "beep", bits });
}
