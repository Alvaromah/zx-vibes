// ZX Spectrum Next 4-channel 8-bit DACs (Soundrive/Covox/SpecDrum families)
// (M5, dna/domain/next-audio.md, ADR-0037): A/B on the left, C/D on the right,
// rest level 0x80, enabled by NextReg 0x08 bit 3, port decode enables in 0x84
// bits 1-7, plus NextReg mirrors 0x2C (B), 0x2D (A+D), 0x2E (C).

export function createDacState() {
  return {
    channels: new Uint8Array([0x80, 0x80, 0x80, 0x80]),
  };
}

export function resetDacState(dac) {
  dac.channels.fill(0x80);
}

export function dacEnabled(nextRegs) {
  return (nextRegs[0x08] & 0x08) !== 0;
}

function setChannel(machine, channel, value) {
  if (!dacEnabled(machine.nextRegs)) return;
  machine.audio.dac.channels[channel] = value & 0xff;
}

/** NextReg 0x2C/0x2D/0x2E mirror writes (0x2C=B, 0x2D=A+D, 0x2E=C). */
export function writeDacNextReg(machine, reg, value) {
  if (reg === 0x2c) setChannel(machine, 1, value);
  else if (reg === 0x2d) {
    setChannel(machine, 0, value);
    setChannel(machine, 3, value);
  } else if (reg === 0x2e) setChannel(machine, 2, value);
  else return false;
  return true;
}

/**
 * Write a DAC port (decoded by low byte). Returns true when a card-enabled port
 * consumed the write (the DAC may still ignore it while NextReg 0x08 bit 3 is 0).
 */
export function writeDacPort(machine, port, value) {
  const low = port & 0xff;
  const enables = machine.nextRegs[0x84] & 0xff;
  const v = value & 0xff;
  let handled = false;
  const writeA = () => { setChannel(machine, 0, v); };
  const writeB = () => { setChannel(machine, 1, v); };
  const writeC = () => { setChannel(machine, 2, v); };
  const writeD = () => { setChannel(machine, 3, v); };
  const writeAD = () => { writeA(); writeD(); };
  const writeBC = () => { writeB(); writeC(); };

  // Soundrive mode 1: 0x1F=A, 0x0F=B, 0x4F=C, 0x5F=D.
  if ((enables & 0x02) !== 0) {
    if (low === 0x1f) { writeA(); handled = true; }
    else if (low === 0x0f) { writeB(); handled = true; }
    else if (low === 0x4f) { writeC(); handled = true; }
    else if (low === 0x5f) { writeD(); handled = true; }
  }
  // Soundrive mode 2: 0xF1=A, 0xF3=B, 0xF9=C, 0xFB=D.
  if ((enables & 0x04) !== 0) {
    if (low === 0xf1) { writeA(); handled = true; }
    else if (low === 0xf3) { writeB(); handled = true; }
    else if (low === 0xf9) { writeC(); handled = true; }
    else if (low === 0xfb) { writeD(); handled = true; }
  }
  // Profi Covox: 0x3F=A, 0x5F=D.
  if ((enables & 0x08) !== 0) {
    if (low === 0x3f) { writeA(); handled = true; }
    else if (low === 0x5f) { writeD(); handled = true; }
  }
  // Covox: 0x0F=B, 0x4F=C.
  if ((enables & 0x10) !== 0) {
    if (low === 0x0f) { writeB(); handled = true; }
    else if (low === 0x4f) { writeC(); handled = true; }
  }
  // Pentagon/ATM mono: 0xFB=A+D only when Soundrive mode 2 is disabled.
  if ((enables & 0x20) !== 0 && (enables & 0x04) === 0 && low === 0xfb) {
    writeAD();
    handled = true;
  }
  // GS Covox: 0xB3=B+C.
  if ((enables & 0x40) !== 0 && low === 0xb3) {
    writeBC();
    handled = true;
  }
  // SpecDrum: 0xDF=A+D.
  if ((enables & 0x80) !== 0 && low === 0xdf) {
    writeAD();
    handled = true;
  }
  return handled;
}

/** DAC mixer contribution: left=(A+B)*4, right=(C+D)*4 (0..2040 per side). */
export function mixDac(dacState) {
  const c = dacState.channels;
  return {
    left: (c[0] + c[1]) * 4,
    right: (c[2] + c[3]) * 4,
  };
}
