// Next video timeline advance (M4, ADR-0036): converts executed CPU T-states into
// video dots (2 dots per base T-state, scaled by the CPU turbo multiplier), runs
// the copper, handles NextReg 0x64 offset latching and copper mode-3 frame resets,
// and snapshots video state at the start of each display scanline for raster
// copper/line-interrupt rendering.
import { runCopperUntil } from "./copper.mjs";
import { advanceDma } from "../dma.mjs";
import {
  NEXT_DISPLAY_LINES,
  NEXT_DISPLAY_START_LINE,
  NEXT_FRAME_DOTS,
  NEXT_LINE_DOTS,
  captureLineSnapshot,
  lineNumberForFrameLine,
} from "./raster.mjs";

function enterRasterLine(machine, frameLine, boundaryDots) {
  const video = machine.video;
  if (
    frameLine === NEXT_DISPLAY_START_LINE &&
    video.lineOffsetPending !== video.lineOffset
  ) {
    video.lineOffset = video.lineOffsetPending;
  }
  const lineNumber = lineNumberForFrameLine(frameLine, video.lineOffset);
  if (video.copper.mode === 3 && lineNumber === 0) {
    video.copper.cpc = 0;
    video.copper.pendingHigh = 0;
    video.copper.time = boundaryDots;
    runCopperUntil(machine, boundaryDots);
  }
  if (
    frameLine >= NEXT_DISPLAY_START_LINE &&
    frameLine < NEXT_DISPLAY_START_LINE + NEXT_DISPLAY_LINES
  ) {
    captureLineSnapshot(machine, frameLine - NEXT_DISPLAY_START_LINE);
  }
}

/** Advance the video timeline by `tStates` executed CPU T-states. */
export function advanceNextVideo(machine, tStates, multiplier) {
  const video = machine.video;
  if (!(tStates > 0) || !(multiplier > 0)) return;
  const deltaDots = (tStates * 2) / multiplier;
  const startDots = video.videoDots;
  const endDots = startDots + deltaDots;
  let cursor = startDots;
  let guard = 0;
  while (guard < 64) {
    guard += 1;
    const lineIndex = Math.floor(cursor / NEXT_LINE_DOTS);
    const nextBoundary = (lineIndex + 1) * NEXT_LINE_DOTS;
    if (nextBoundary > endDots + 1e-9) break;
    runCopperUntil(machine, nextBoundary);
    const frameLine =
      Math.floor(nextBoundary / NEXT_LINE_DOTS) % (NEXT_FRAME_DOTS / NEXT_LINE_DOTS);
    enterRasterLine(machine, frameLine, nextBoundary);
    cursor = nextBoundary;
  }
  runCopperUntil(machine, endDots);
  video.videoDots = endDots;
  advanceDma(machine);
}

export { NEXT_FRAME_DOTS, NEXT_LINE_DOTS };
