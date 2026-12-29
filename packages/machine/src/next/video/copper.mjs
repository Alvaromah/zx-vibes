// ZX Spectrum Next Copper (M4, dna/domain/next-advanced-video.md, ADR-0036).
//
// 2 KiB instruction memory (1024 little-endian 16-bit instructions):
//   WAIT  = 1hhhhhhv vvvvvvvv  wait for line v and dot >= h*8 (h 0..63)
//   MOVE  = 0rrrrrrr vvvvvvvv  write value to NextReg 0..0x7F (0 = NOP)
//   HALT  = 0xFFFF             WAIT 511,63 (never matches)
// NextReg 0x60 byte upload, 0x61/0x62 address/control, 0x63 atomic word upload.
// Execution advances with the raster timeline; WAIT comparisons use the same
// line numbers as the line interrupt/active-line registers (NextReg 0x64 offset).
import {
  NEXT_FRAME_DOTS,
  NEXT_FRAME_LINES,
  NEXT_LINE_DOTS,
  frameLineForLineNumber,
} from "./raster.mjs";

export function createCopperState() {
  return {
    memory: new Uint8Array(2048),
    addr: 0, // byte address 0..2047 (0x61 low8 + 0x62 low3)
    mode: 0, // bits 7-6 of 0x62: 0 stop, 1 start, 2 resume, 3 start+frame reset
    cpc: 0, // 10-bit instruction counter 0..1023
    pendingHigh: 0, // first byte of 0x63 16-bit upload
    time: 0, // monotonic copper time floor (video dots)
    running: false, // re-entrancy guard
  };
}

export function resetCopperState(copper) {
  copper.memory.fill(0);
  copper.addr = 0;
  copper.mode = 0;
  copper.cpc = 0;
  copper.pendingHigh = 0;
  copper.time = 0;
  copper.running = false;
}

export function readCopperReg(copper, reg) {
  if (reg === 0x61) return copper.addr & 0xff;
  if (reg === 0x62) return ((copper.mode & 0x03) << 6) | ((copper.addr >> 8) & 0x07);
  return undefined;
}

/** Earliest video-dot timestamp >= atDots at which WAIT(v,h) matches, or Infinity. */
export function copperWaitTime(video, lineValue, h, atDots = video.videoDots) {
  if (lineValue >= NEXT_FRAME_LINES) return Infinity;
  if (h * 8 >= NEXT_LINE_DOTS) return Infinity;
  const targetFrameLine = frameLineForLineNumber(lineValue, video.lineOffset);
  const frameIndex = Math.floor(atDots / NEXT_FRAME_DOTS);
  const pos = atDots - frameIndex * NEXT_FRAME_DOTS;
  const frameLine = Math.floor(pos / NEXT_LINE_DOTS);
  const dot = Math.floor(pos - frameLine * NEXT_LINE_DOTS);
  if (frameLine === targetFrameLine && dot >= h * 8) return atDots;
  const targetPos = targetFrameLine * NEXT_LINE_DOTS + h * 8;
  if (targetPos > pos) return frameIndex * NEXT_FRAME_DOTS + targetPos;
  return (frameIndex + 1) * NEXT_FRAME_DOTS + targetPos;
}

/**
 * Execute the copper list up to `targetDots` (video dots). WAIT instructions
 * advance copper time to the exact raster position they match; MOVE writes go
 * through the normal NextReg write path.
 */
export function runCopperUntil(machine, targetDots) {
  const copper = machine.video.copper;
  if (copper.running || copper.mode === 0) return;
  copper.running = true;
  try {
    let at = Math.max(machine.video.videoDots, copper.time);
    let executed = 0;
    while (copper.mode !== 0) {
      executed += 1;
      if (executed > 4096) break;
      const byteAddress = (copper.cpc & 0x3ff) * 2;
      const word =
        ((copper.memory[byteAddress] & 0xff) << 8) |
        (copper.memory[(byteAddress + 1) & 0x7ff] & 0xff);
      if (word === 0xffff) break; // HALT
      if ((word & 0x8000) !== 0) {
        const h = (word >> 9) & 0x3f;
        const v = word & 0x1ff;
        const when = copperWaitTime(machine.video, v, h, at);
        if (!Number.isFinite(when) || when > targetDots) break;
        if (when > at) at = when;
        copper.cpc = (copper.cpc + 1) & 0x3ff;
        continue;
      }
      const reg = (word >> 8) & 0x7f;
      const value = word & 0xff;
      copper.cpc = (copper.cpc + 1) & 0x3ff;
      if (reg !== 0 && copper.mode !== 0 && typeof machine.writeNextReg === "function") {
        machine.writeNextReg(reg, value);
      }
    }
    copper.time = Math.max(copper.time, at);
  } finally {
    copper.running = false;
  }
}

/** Write a copper-owned NextReg (0x60..0x63); returns true when handled. */
export function writeCopperReg(machine, reg, value) {
  const copper = machine.video.copper;
  const v = value & 0xff;
  if (reg === 0x60) {
    copper.memory[copper.addr & 0x7ff] = v;
    copper.addr = (copper.addr + 1) & 0x7ff;
    return true;
  }
  if (reg === 0x61) {
    copper.addr = (copper.addr & 0x700) | v;
    return true;
  }
  if (reg === 0x62) {
    const newMode = (v >> 6) & 0x03;
    const high = (v & 0x07) << 8;
    copper.addr = (copper.addr & 0xff) | high;
    if (newMode !== copper.mode) {
      copper.mode = newMode;
      if (newMode === 1 || newMode === 3) {
        copper.cpc = 0;
        copper.pendingHigh = 0;
        copper.time = machine.video.videoDots;
      }
      if (newMode !== 0) runCopperUntil(machine, machine.video.videoDots);
    }
    return true;
  }
  if (reg === 0x63) {
    if ((copper.addr & 0x01) === 0) {
      copper.pendingHigh = v;
      copper.addr = (copper.addr + 1) & 0x7ff;
    } else {
      const even = (copper.addr - 1) & 0x7fe;
      copper.memory[even] = copper.pendingHigh;
      copper.memory[even + 1] = v;
      copper.addr = (copper.addr + 1) & 0x7ff;
    }
    return true;
  }
  return false;
}
