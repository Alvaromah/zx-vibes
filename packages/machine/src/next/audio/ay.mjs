// ZX Spectrum Next TurboSound Next (M5, dna/domain/next-audio.md, ADR-0037):
// three AY-3-8912/YM2149-compatible PSGs sharing ports 0xFFFD (select/read),
// 0xBFFD (data write) and 0xBFF5 (chip id + register read). Each chip has 16
// registers, three tone generators (12-bit periods), one noise generator
// (17-bit LFSR, R6 period, half-rate clock), a shared 32-level envelope with
// R13 restart, fixed/envelope volumes with YM/AY tables, active-low R7 mixer,
// per-chip pan from the select byte, global ABC/ACB stereo (NextReg 0x08 bit 5),
// per-chip mono (NextReg 0x09 bits 7-5), Turbosound enable (0x08 bit 1) and
// chip mode/hold (NextReg 0x06 bits 1-0). Levels are the mixer's 0..255 units.

export const AY_CHIP_COUNT = 3;
export const AY_TICK_MASTER_CYCLES = 128; // 28 MHz / 16 / 8 = 218,750 Hz

// YM2149 32-entry logarithmic volume table (5-bit volume index).
export const AY_VOLUME_TABLE_YM = Object.freeze([
  0x00, 0x01, 0x01, 0x02, 0x02, 0x03, 0x03, 0x04,
  0x06, 0x07, 0x09, 0x0a, 0x0c, 0x0e, 0x11, 0x13,
  0x17, 0x1b, 0x20, 0x25, 0x2c, 0x35, 0x3e, 0x47,
  0x54, 0x66, 0x77, 0x88, 0xa1, 0xc0, 0xe0, 0xff,
]);
// AY-3-8910 16-entry table.
export const AY_VOLUME_TABLE_AY = Object.freeze([
  0x00, 0x03, 0x04, 0x06, 0x0a, 0x0f, 0x15, 0x22,
  0x28, 0x41, 0x5b, 0x72, 0x90, 0xb5, 0xd7, 0xff,
]);

function createAyChip() {
  const regs = new Uint8Array(16);
  regs[7] = 0xff; // all channels disabled (active-low mixer reset)
  return {
    regs,
    addr: 0,
    toneCount: new Int32Array(3),
    toneOutput: new Uint8Array(3),
    noiseDiv: 0,
    noiseCount: 0,
    noiseLfsr: 1,
    noiseOutput: 0,
    envCount: 0,
    envLevel: 0,
    envDir: 1,
    envHolding: false,
    envStarted: false,
  };
}

export function createAyChipState() {
  return createAyChip();
}

export function resetAyChip(chip) {
  chip.regs.fill(0);
  chip.regs[7] = 0xff; // all channels disabled (active-low) after reset
  chip.addr = 0;
  chip.toneCount.fill(0);
  chip.toneOutput.fill(0);
  chip.noiseDiv = 0;
  chip.noiseCount = 0;
  chip.noiseLfsr = 1;
  chip.noiseOutput = 0;
  chip.envCount = 0;
  chip.envLevel = 0;
  chip.envDir = 1;
  chip.envHolding = false;
  chip.envStarted = false;
}

export function createAyState() {
  return {
    chips: Array.from({ length: AY_CHIP_COUNT }, () => createAyChip()),
    selected: 3, // select value 3 = chip 0 (values: 3->0, 2->1, 1->2, 0->unused)
    pans: [3, 3, 3], // bit 1 left, bit 0 right (both after reset)
    ticks: 0, // absolute chip tick clock floor(master / 128)
  };
}

export function resetAyState(ay, keepTicks = false) {
  for (const chip of ay.chips) resetAyChip(chip);
  ay.selected = 3;
  ay.pans = [3, 3, 3];
  if (!keepTicks) ay.ticks = 0;
}

function selectedChipIndex(ay) {
  const v = ay.selected & 3;
  // 11=chip 0, 10=chip 1, 01=chip 2, 00=chip 0 as well (Klive/Next behaviour).
  return v === 0 ? 0 : 3 - v;
}

function resetEnvelope(chip, shape) {
  const attack = (shape & 0x04) !== 0;
  chip.envCount = 0;
  chip.envLevel = attack ? 0 : 31;
  chip.envDir = attack ? 1 : -1;
  chip.envHolding = false;
  chip.envStarted = true;
}

function envelopeBoundary(chip, shape) {
  const cont = (shape & 0x08) !== 0;
  const attack = (shape & 0x04) !== 0;
  const alt = (shape & 0x02) !== 0;
  const hold = (shape & 0x01) !== 0;
  if (!cont) {
    chip.envHolding = true;
    chip.envLevel = attack ? 31 : 0;
    return;
  }
  if (!alt) {
    chip.envLevel = attack ? 0 : 31;
    chip.envDir = attack ? 1 : -1;
    return;
  }
  if (hold) {
    chip.envHolding = true;
    return;
  }
  if (chip.envDir > 0) {
    chip.envDir = -1;
    chip.envLevel = 30;
  } else {
    chip.envDir = 1;
    chip.envLevel = 1;
  }
}

function stepEnvelope(chip) {
  if (!chip.envStarted) return;
  if (chip.envHolding) return;
  const shape = chip.regs[13] & 0x0f;
  if (chip.envLevel >= 31 && chip.envDir > 0) {
    envelopeBoundary(chip, shape);
    return;
  }
  if (chip.envLevel <= 0 && chip.envDir < 0) {
    envelopeBoundary(chip, shape);
    return;
  }
  chip.envLevel += chip.envDir;
}

function advanceNoise(chip) {
  // 17-bit LFSR: feedback = old bit0 XOR old bit3, output = new bit0
  // (verified AY-3-8910/YM2149 algorithm, seed 1).
  const bit = ((chip.noiseLfsr & 1) ^ ((chip.noiseLfsr >> 3) & 1)) & 1;
  chip.noiseLfsr = (chip.noiseLfsr >> 1) | (bit << 16);
  chip.noiseOutput = chip.noiseLfsr & 1;
}

function chipTick(chip) {
  // Tone channels: period 0 behaves as 1; each period completion toggles output.
  for (let ch = 0; ch < 3; ch += 1) {
    const lo = chip.regs[ch * 2] & 0xff;
    const hi = chip.regs[ch * 2 + 1] & 0x0f;
    const period = ((hi << 8) | lo) || 1;
    chip.toneCount[ch] -= 1;
    if (chip.toneCount[ch] <= 0) {
      chip.toneCount[ch] = period;
      chip.toneOutput[ch] ^= 1;
    }
  }
  // Noise clock is half the tone tick rate.
  chip.noiseDiv ^= 1;
  if (chip.noiseDiv === 0) {
    const period = (chip.regs[6] & 0x1f) || 1;
    chip.noiseCount += 1;
    if (chip.noiseCount >= period) {
      chip.noiseCount = 0;
      advanceNoise(chip);
    }
  }
  // Envelope period (16-bit R12:R11), 0 behaves as 1 tick per step.
  const envPeriod = ((chip.regs[12] << 8) | chip.regs[11]) || 1;
  chip.envCount += 1;
  if (chip.envCount >= envPeriod) {
    chip.envCount = 0;
    stepEnvelope(chip);
  }
}

/** Advance all AY generators to absolute master cycle `targetMaster` (28 MHz). */
export function advanceAyToMaster(ay, targetMaster) {
  const targetTicks = Math.floor(targetMaster / AY_TICK_MASTER_CYCLES);
  let steps = targetTicks - ay.ticks;
  if (steps <= 0) return;
  ay.ticks = targetTicks;
  // Long spans are only clamped for pathological inputs; normal calls are small.
  while (steps > 0) {
    for (const chip of ay.chips) chipTick(chip);
    steps -= 1;
  }
}

function channelLevel(chip, channel, ayMode) {
  const volumeReg = chip.regs[8 + channel] & 0xff;
  const usesEnvelope = (volumeReg & 0x10) !== 0;
  let level;
  if (usesEnvelope) {
    const envIndex = ayMode ? (chip.envLevel >> 1) & 0x0f : chip.envLevel & 0x1f;
    level = ayMode ? AY_VOLUME_TABLE_AY[envIndex] : AY_VOLUME_TABLE_YM[envIndex];
  } else {
    const vol = volumeReg & 0x0f;
    if (ayMode) {
      level = AY_VOLUME_TABLE_AY[vol];
    } else {
      level = vol === 0 ? 0 : AY_VOLUME_TABLE_YM[vol * 2 + 1];
    }
  }
  const mixer = chip.regs[7] & 0xff;
  const toneDisabled = ((mixer >> channel) & 1) !== 0;
  const noiseDisabled = ((mixer >> (channel + 3)) & 1) !== 0;
  const tone = (chip.toneOutput[channel] & 1) !== 0 || toneDisabled;
  const noise = (chip.noiseOutput & 1) !== 0 || noiseDisabled;
  const mixed = tone && noise;
  return mixed ? level : 0;
}

/** Per-channel output levels (0..255) of one chip under the current audio mode. */
export function ayChipOutputs(chip, ayMode) {
  return [channelLevel(chip, 0, ayMode), channelLevel(chip, 1, ayMode), channelLevel(chip, 2, ayMode)];
}

/**
 * Mix the three AY chips into stereo 12-bit-range AY sums (0..765 per side per
 * chip; up to 2295 with three chips in mono). Honors Turbosound enable, ABC/ACB,
 * per-chip mono and pan. `nextRegs06/08/09` supply the mode/control bits.
 */
export function mixAy(ayState, nextRegs) {
  const chipMode = nextRegs[0x06] & 0x03;
  if (chipMode === 3) return { left: 0, right: 0 };
  const ayMode = chipMode === 1; // 01 = AY-3-8910; 00/10 = YM/ZXN
  const turboSound = (nextRegs[0x08] & 0x02) !== 0;
  const acb = (nextRegs[0x08] & 0x20) !== 0;
  const monoBits = nextRegs[0x09] & 0xe0;
  const selected = selectedChipIndex(ayState);
  let left = 0;
  let right = 0;
  for (let chipIndex = 0; chipIndex < AY_CHIP_COUNT; chipIndex += 1) {
    if (!turboSound && chipIndex !== selected) continue;
    const chip = ayState.chips[chipIndex];
    const outputs = ayChipOutputs(chip, ayMode);
    const mono = (monoBits & (0x20 << chipIndex)) !== 0;
    let chipLeft;
    let chipRight;
    if (mono) {
      chipLeft = outputs[0] + outputs[1] + outputs[2];
      chipRight = chipLeft;
    } else if (acb) {
      chipLeft = outputs[0] + outputs[2];
      chipRight = outputs[1] + outputs[2];
    } else {
      chipLeft = outputs[0] + outputs[1];
      chipRight = outputs[1] + outputs[2];
    }
    const pan = ayState.pans[chipIndex] ?? 3;
    if ((pan & 2) !== 0) left += chipLeft;
    if ((pan & 1) !== 0) right += chipRight;
  }
  return { left, right };
}

/** Port 0xFFFD write: chip select/pan (when Turbosound enabled) or register select. */
export function writeAyAddressPort(machine, value) {
  const nextRegs = machine.nextRegs;
  const ay = machine.audio.ay;
  if ((nextRegs[0x06] & 0x03) === 3) return; // held in reset
  const v = value & 0xff;
  if ((v & 0x80) !== 0) {
    if ((v & 0x1c) !== 0x1c) return;
    const turboSound = (nextRegs[0x08] & 0x02) !== 0;
    if (!turboSound) return; // selection frozen while TurboSound disabled
    // The pan bits are applied even for chip value 00 (which selects chip 0).
    ay.selected = v & 0x03;
    const chipIndex = selectedChipIndex(ay);
    if (chipIndex >= 0) ay.pans[chipIndex] = (((v >> 6) & 1) << 1) | ((v >> 5) & 1);
    return;
  }
  if ((v & 0xe0) !== 0) return; // register select requires bits 7-5 clear
  const chipIndex = selectedChipIndex(ay);
  if (chipIndex < 0) return;
  ay.chips[chipIndex].addr = v & 0x1f;
}

/** Port 0xBFFD write: write the selected register of the selected chip. */
export function writeAyDataPort(machine, value) {
  const nextRegs = machine.nextRegs;
  if ((nextRegs[0x06] & 0x03) === 3) return;
  const ay = machine.audio.ay;
  const chipIndex = selectedChipIndex(ay);
  if (chipIndex < 0) return;
  const chip = ay.chips[chipIndex];
  const addr = chip.addr & 0x1f;
  if (addr >= 16) return;
  chip.regs[addr] = value & 0xff;
  if (addr === 13) resetEnvelope(chip, value & 0x0f);
}

/** Port 0xFFFD read: selected register of the selected chip (AY/YM read masks). */
export function readAyAddressPort(machine) {
  const nextRegs = machine.nextRegs;
  if ((nextRegs[0x06] & 0x03) === 3) return 0xff;
  const ay = machine.audio.ay;
  const chipIndex = selectedChipIndex(ay);
  if (chipIndex < 0) return 0xff;
  const chip = ay.chips[chipIndex];
  const addr = chip.addr & 0x1f;
  const ayMode = (nextRegs[0x06] & 0x03) === 1;
  if (addr >= 16) {
    if (!ayMode) return 0xff;
    return chip.regs[addr & 0x0f] & 0xff;
  }
  const v = chip.regs[addr] & 0xff;
  if (!ayMode) return v;
  if (addr === 1 || addr === 3 || addr === 5) return v & 0x0f;
  if (addr === 6) return v & 0x1f;
  if (addr === 8 || addr === 9 || addr === 10) return v & 0x1f;
  if (addr === 13) return v & 0x0f;
  return v;
}

/** Port 0xBFF5 read: selected chip ID in bits 7-6, register address in bits 4-0. */
export function readAyInfoPort(machine) {
  const nextRegs = machine.nextRegs;
  if ((nextRegs[0x06] & 0x03) === 3) return 0xc0;
  const ay = machine.audio.ay;
  const chipIndex = selectedChipIndex(ay);
  if (chipIndex < 0) return 0xc0;
  const id = 3 - chipIndex; // PSG0=3, PSG1=2, PSG2=1 (bits 7-6)
  const addr = ay.chips[chipIndex].addr & 0x1f;
  return ((id & 3) << 6) | addr;
}

export { selectedChipIndex };
