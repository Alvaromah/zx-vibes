// Next raster timing helpers (M4, dna/domain/next-advanced-video.md, ADR-0036).
// The toolkit Next profile runs the 48K timing shape: 312 lines x 448 dots
// (224 base T-states per line, 69,888 base T per frame), with the wide area at
// frame lines 32..287 and the ULA display area at frame lines 64..255.
// Line numbers follow NextReg 0x64: line 0 is the first display line, offset by
// the Vertical Line Count Offset register (0x64).
export const NEXT_FRAME_LINES = 312;
export const NEXT_LINE_DOTS = 448;
export const NEXT_FRAME_DOTS = NEXT_FRAME_LINES * NEXT_LINE_DOTS; // 139,776 dots
export const NEXT_LINE_BASE_T = 224;
export const NEXT_FRAME_BASE_T = NEXT_FRAME_LINES * NEXT_LINE_BASE_T; // 69,888
export const NEXT_DISPLAY_START_LINE = 64;
export const NEXT_WIDE_START_LINE = 32;
export const NEXT_DISPLAY_LINES = 192;
export const NEXT_LINE_INTERRUPT_WINDOW_BASE_T = 32;

export function rasterLineOffset(nextRegs) {
  return nextRegs[0x64] & 0xff;
}

/** Line number (from the display area, plus 0x64 offset) for a frame line. */
export function lineNumberForFrameLine(frameLine, offset) {
  const n = frameLine - NEXT_DISPLAY_START_LINE + (offset & 0xff);
  return ((n % NEXT_FRAME_LINES) + NEXT_FRAME_LINES) % NEXT_FRAME_LINES;
}

/** Frame line for a copper/line-interrupt line number under an offset. */
export function frameLineForLineNumber(lineNumber, offset) {
  const n = lineNumber + NEXT_DISPLAY_START_LINE - (offset & 0xff);
  return ((n % NEXT_FRAME_LINES) + NEXT_FRAME_LINES) % NEXT_FRAME_LINES;
}

/** Current beam position for a monotonic video-dot timestamp. */
export function rasterPosition(video, videoDots = video.videoDots) {
  const frameIndex = Math.floor(videoDots / NEXT_FRAME_DOTS);
  const pos = videoDots - frameIndex * NEXT_FRAME_DOTS;
  const frameLine = Math.floor(pos / NEXT_LINE_DOTS);
  const dot = Math.floor(pos - frameLine * NEXT_LINE_DOTS);
  const lineNumber = lineNumberForFrameLine(frameLine, video.lineOffset);
  return { frameIndex, frameLine, dot, lineNumber };
}

/** Active video line registers 0x1E (bit 8) / 0x1F (low 8 bits). */
export function activeVideoLine(machine) {
  const { lineNumber } = rasterPosition(machine.video);
  return lineNumber & 0x1ff;
}

/** The ULA frame interrupt window in CPU T-states (0..32*multiplier). */
export function frameInterruptWindowActive(machine, t, multiplier) {
  const frame = NEXT_FRAME_BASE_T * multiplier;
  const f = ((t % frame) + frame) % frame;
  return f < NEXT_LINE_INTERRUPT_WINDOW_BASE_T * multiplier;
}

/** The line interrupt window: 32 base T before the target line's frame start. */
export function lineInterruptWindowActive(machine, t, multiplier) {
  const nextRegs = machine.nextRegs;
  if ((nextRegs[0x22] & 0x02) === 0) return false;
  const lineValue = (nextRegs[0x23] & 0xff) | ((nextRegs[0x22] & 0x01) << 8);
  if (lineValue >= NEXT_FRAME_LINES) return false;
  const targetFrameLine = frameLineForLineNumber(lineValue, machine.video.lineOffset);
  const frame = NEXT_FRAME_BASE_T * multiplier;
  const startBase =
    ((targetFrameLine * NEXT_LINE_BASE_T - NEXT_LINE_INTERRUPT_WINDOW_BASE_T) %
      NEXT_FRAME_BASE_T +
      NEXT_FRAME_BASE_T) %
    NEXT_FRAME_BASE_T;
  const start = startBase * multiplier;
  const length = NEXT_LINE_INTERRUPT_WINDOW_BASE_T * multiplier;
  const f = ((t % frame) + frame) % frame;
  if (start + length <= frame) return f >= start && f < start + length;
  const end = start + length - frame;
  return f >= start || f < end;
}

/** True when the frame interrupt (0x22 bit 2 clear) or line interrupt is active. */
export function nextInterruptActive(machine, t, multiplier) {
  if (machine.video.timexInterruptDisable) return false;
  const regs = machine.nextRegs;
  let active = false;
  if ((regs[0x22] & 0x04) === 0) {
    active = frameInterruptWindowActive(machine, t, multiplier);
  }
  if (!active && (regs[0x22] & 0x02) !== 0) {
    active = lineInterruptWindowActive(machine, t, multiplier);
  }
  return active;
}

function ensureRasterLines(video) {
  if (video.rasterLines) return video.rasterLines;
  const lines = new Array(NEXT_DISPLAY_LINES);
  for (let i = 0; i < NEXT_DISPLAY_LINES; i += 1) {
    lines[i] = {
      valid: false,
      nextRegs: new Uint8Array(256),
      palettes: new Uint16Array(video.palettes.length),
      spriteAttributes: new Uint8Array(video.sprites.attributes.length),
      clips: new Uint8Array(video.clips.length * 4),
      border: 0,
    };
  }
  video.rasterLines = lines;
  return lines;
}

/**
 * Snapshot the video state at the start of an output scanline (0..191) so
 * renderNextFrame can reproduce copper/line-interrupt raster splits per line.
 * The palette RAM, NextRegs, clip windows, sprite attributes and border are
 * captured; tilemap/Layer2/pattern RAM contents remain shared (final state).
 */
export function captureLineSnapshot(machine, outputLine) {
  if (outputLine < 0 || outputLine >= NEXT_DISPLAY_LINES) return;
  const lines = ensureRasterLines(machine.video);
  const snap = lines[outputLine];
  snap.nextRegs.set(machine.nextRegs);
  snap.palettes.set(machine.video.palettes);
  snap.spriteAttributes.set(machine.video.sprites.attributes);
  for (let i = 0; i < machine.video.clips.length; i += 1) {
    const clip = machine.video.clips[i];
    snap.clips[i * 4] = clip.x1;
    snap.clips[i * 4 + 1] = clip.x2;
    snap.clips[i * 4 + 2] = clip.y1;
    snap.clips[i * 4 + 3] = clip.y2;
  }
  snap.border = machine.border & 0x07;
  snap.valid = true;
}

/** Whether any captured display-line snapshot is available for rendering. */
export function hasRasterSnapshots(video) {
  return Boolean(video.rasterLines && video.rasterLines.some((snap) => snap.valid));
}
