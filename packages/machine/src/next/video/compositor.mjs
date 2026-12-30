// Next compositor (M3/M4, dna/domain/next-video.md, next-advanced-video.md,
// ADR-0035/ADR-0036): composes ULA/LoRes/Timex + Tilemap mixed into U, Layer 2
// (L), sprites (S) with the six 0x15 layer orders, Layer 2 priority colour,
// ULA+Tilemap stencil mode, blend modes 6/7 with the 0x68 blend-source selection,
// global transparency, fallback colour (0x4A) and the 256x192 active window.
import { fallbackColour9, paletteRgb9 } from "./palette.mjs";
import { renderUlaPixel, ulaBorderColour9 } from "./ula.mjs";
import { sampleLayer2Pixel } from "./layer2.mjs";
import { sampleTilemapPixel, tilemapEnabled } from "./tilemap.mjs";
import {
  resolveSprites,
  sampleSpritesPixel,
  spritesOnLine,
  SPRITE_STATUS_MAX,
} from "./sprites.mjs";
import { hasRasterSnapshots } from "./raster.mjs";

export const NEXT_FRAME_WIDTH = 256;
export const NEXT_FRAME_HEIGHT = 192;
export const NEXT_FRAME_SIZE = NEXT_FRAME_WIDTH * NEXT_FRAME_HEIGHT;

// NextReg 0x15 bits 4-2: six top-first layer orders among S, L, U.
const LAYER_ORDERS = [
  ["S", "L", "U"], // 000 SLU
  ["L", "S", "U"], // 001 LSU
  ["S", "U", "L"], // 010 SUL
  ["L", "U", "S"], // 011 LUS
  ["U", "S", "L"], // 100 USL
  ["U", "L", "S"], // 101 ULS
];

function blendChannels(a, b, adjust) {
  const r = Math.min(7, Math.max(0, ((a >> 6) & 7) + ((b >> 6) & 7) + adjust));
  const g = Math.min(7, Math.max(0, ((a >> 3) & 7) + ((b >> 3) & 7) + adjust));
  const bl = Math.min(7, Math.max(0, (a & 7) + (b & 7) + adjust));
  return (r << 6) | (g << 3) | bl;
}

/** Mix ULA and tilemap into the combined U layer (stencil or per-tile priority). */
function mixUlaTilemap(machine, ulaColour, tile) {
  const nextRegs = machine.nextRegs;
  const stencil =
    (nextRegs[0x68] & 0x01) !== 0 &&
    (nextRegs[0x68] & 0x80) === 0 &&
    tilemapEnabled(nextRegs);
  if (stencil) {
    if (ulaColour === null || tile === null) return null;
    return ulaColour & tile.colour;
  }
  if (tile !== null && tile.aboveUla) {
    return tile.colour;
  }
  if (ulaColour !== null) return ulaColour;
  if (tile !== null) return tile.colour;
  return null;
}

function blendModePixel(machine, ulaLayer, tile, ulaSource, layer2, sprites) {
  const nextRegs = machine.nextRegs;
  const blendSourceBits = (nextRegs[0x68] >> 5) & 0x03;
  const adjust = ((nextRegs[0x15] >> 2) & 0x07) === 7 ? -5 : 0;
  let source = null;
  let nonSource = null;
  if (blendSourceBits === 0) {
    source = ulaSource;
    nonSource = tile;
  } else if (blendSourceBits === 2) {
    source = mixUlaTilemap(machine, ulaSource, tile);
  } else if (blendSourceBits === 3) {
    source = tile === null ? null : tile.colour;
    nonSource = ulaLayer === null ? null : { colour: ulaLayer, aboveUla: false };
  }
  const layer2Colour = layer2 === null ? null : layer2.colour;
  let blended = null;
  if (layer2Colour !== null) {
    blended =
      source === null ? layer2Colour : blendChannels(layer2Colour, source, adjust);
  }
  if (layer2 !== null && layer2.priority && blended !== null) return blended;
  const nonSourceColour = nonSource === null ? null : nonSource.colour;
  // Non-source layer sits above sprites when it has priority over the source,
  // otherwise below sprites; the blended layer is always at the bottom.
  let nonSourceAboveSprites = false;
  if (blendSourceBits === 0) {
    nonSourceAboveSprites = tile !== null && tile.aboveUla;
  } else if (blendSourceBits === 3) {
    nonSourceAboveSprites = ulaSource !== null && (tile === null || !tile.aboveUla);
  }
  if (nonSourceAboveSprites) {
    if (nonSourceColour !== null) return nonSourceColour;
    if (sprites !== null) return sprites.colour;
    if (blended !== null) return blended;
    return null;
  }
  if (sprites !== null) return sprites.colour;
  if (nonSourceColour !== null && blendSourceBits !== 2) return nonSourceColour;
  if (blended !== null) return blended;
  return null;
}

function composePixel(machine, ulaColour, tile, layer2, sprites, ulaSource) {
  const priority = (machine.nextRegs[0x15] >> 2) & 0x07;
  if (priority === 6 || priority === 7) {
    return blendModePixel(machine, ulaColour, tile, ulaSource, layer2, sprites);
  }
  const ulaMixed = mixUlaTilemap(machine, ulaColour, tile);
  if (layer2 !== null && layer2.priority) return layer2.colour;
  const layers = {
    S: sprites === null ? null : sprites.colour,
    L: layer2 === null ? null : layer2.colour,
    U: ulaMixed,
  };
  const order = LAYER_ORDERS[priority] ?? LAYER_ORDERS[0];
  for (const key of order) {
    if (layers[key] !== null) return layers[key];
  }
  return null;
}

function createSnapshotView(machine, snap) {
  const baseVideo = machine.video;
  const clips = baseVideo.clips.map((_, i) => ({
    x1: snap.clips[i * 4],
    x2: snap.clips[i * 4 + 1],
    y1: snap.clips[i * 4 + 2],
    y2: snap.clips[i * 4 + 3],
    index: 0,
  }));
  const sprites = Object.create(baseVideo.sprites);
  sprites.attributes = snap.spriteAttributes;
  const video = Object.create(baseVideo);
  video.palettes = snap.palettes;
  video.clips = clips;
  video.sprites = sprites;
  video.rasterLines = null;
  const view = Object.create(machine);
  view.nextRegs = snap.nextRegs;
  view.video = video;
  view.border = snap.border;
  return view;
}

/**
 * Render the Next screen into a 256x192 RGBA framebuffer (the standard active
 * display window at global coordinates (32,32)..(287,223)). When raster line
 * snapshots were captured during frame execution, each output line is rendered
 * with the state captured at that line (copper / line-interrupt splits).
 */
export function renderNextFrame(machine, options = {}) {
  const frame = options.frame ?? 0;
  const width = NEXT_FRAME_WIDTH;
  const height = NEXT_FRAME_HEIGHT;
  const data = new Uint8Array(width * height * 4);
  const useSnapshots = options.useSnapshots !== false && hasRasterSnapshots(machine.video);
  const liveResolved = useSnapshots ? null : resolveSprites(machine);
  let cursor = 0;
  for (let y = 0; y < height; y += 1) {
    const globalY = y + 32;
    let view = machine;
    let resolved = liveResolved;
    let trackStatus = true;
    if (useSnapshots) {
      const snap = machine.video.rasterLines[y];
      if (snap && snap.valid) {
        view = createSnapshotView(machine, snap);
        resolved = resolveSprites(view);
        trackStatus = false;
      } else {
        resolved = resolveSprites(machine);
      }
    }
    const nextRegs = view.nextRegs;
    const priority = (nextRegs[0x15] >> 2) & 0x07;
    const fallback = fallbackColour9(nextRegs);
    const active = spritesOnLine(resolved, globalY);
    if (trackStatus && active.length > 100) {
      view.video.sprites.status |= SPRITE_STATUS_MAX;
    }
    for (let x = 0; x < width; x += 1) {
      const gx = x + 32;
      const gy = globalY;
      const ula = renderUlaPixel(view, x, y, frame, 0, false);
      const tile = sampleTilemapPixel(view, gx, gy, 0);
      const layer2 = sampleLayer2Pixel(view, gx, gy, 0);
      const sprites = sampleSpritesPixel(view, gx, gy, {
        resolved,
        active,
        trackStatus,
      });
      let ulaSource = ula;
      if (priority === 6 || priority === 7) {
        ulaSource = renderUlaPixel(view, x, y, frame, 0, true);
      }
      const colour9 = composePixel(view, ula, tile, layer2, sprites, ulaSource);
      const rgb = paletteRgb9(colour9 === null ? fallback : colour9);
      data[cursor] = rgb[0];
      data[cursor + 1] = rgb[1];
      data[cursor + 2] = rgb[2];
      data[cursor + 3] = 255;
      cursor += 4;
    }
  }
  return { width, height, data };
}

/** The Next ULA border colour (NextReg 0xFE border) as an RGB triple. */
export function nextBorderRgb(machine, colour = machine.border) {
  return paletteRgb9(ulaBorderColour9(machine, colour));
}
