import { createVideoState, resetVideoState } from "./palette.mjs";
import { createSpriteState, resetSpriteState } from "./sprites.mjs";
import { createCopperState, resetCopperState } from "./copper.mjs";

/** Create the complete M4 Next video state (palette/U/frames, sprites, copper, raster). */
export function createNextVideoState() {
  const video = createVideoState();
  video.sprites = createSpriteState();
  video.copper = createCopperState();
  video.videoDots = 0;
  video.lineOffset = 0;
  video.lineOffsetPending = 0;
  video.timexInterruptDisable = false;
  video.rasterLines = null;
  return video;
}

/** Reset all video state (palettes, clips, sprites, copper, raster timeline). */
export function resetNextVideoState(video) {
  resetVideoState(video);
  resetSpriteState(video.sprites);
  resetCopperState(video.copper);
  video.videoDots = 0;
  video.lineOffset = 0;
  video.lineOffsetPending = 0;
  video.timexInterruptDisable = false;
  video.rasterLines = null;
}
