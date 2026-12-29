// ZX Spectrum Next hardware sprites (M4, dna/domain/next-advanced-video.md, ADR-0036).
//
// 128 sprites x 5 attribute bytes, 16 KiB pattern memory (64 256-byte slots; 8-bit
// patterns use a full slot, 4-bit patterns use 128-byte halves selected by N6),
// 512x512 wrapping sprite space, 1x/2x/4x/8x scaling, rotate-then-mirror
// orientation, palette offset, 4/8-bit transparency (NextReg 0x4B), relative
// composite/unified anchors, over-border/clip rules, sprite-0-or-127 topmost and
// dot-exact collision / per-line sprite count flags (port 0x303B read).
import { paletteEntry, paletteEntryColour } from "./palette.mjs";

export const SPRITE_COUNT = 128;
export const SPRITE_ATTR_COUNT = 5;
export const SPRITE_PATTERN_SIZE = 0x4000;
export const SPRITE_STATUS_COLLISION = 0x01;
export const SPRITE_STATUS_MAX = 0x02;

export function createSpriteState() {
  return {
    attributes: new Uint8Array(SPRITE_COUNT * SPRITE_ATTR_COUNT),
    patterns: new Uint8Array(SPRITE_PATTERN_SIZE),
    nextRegIndex: 0, // NextReg 0x34 sprite select
    portSpriteIndex: 0, // port 0x303B sprite attribute select
    portAttrByte: 0, // next attribute byte 0..4
    portPatternSlot: 0, // 0..63
    portPatternHalf: 0, // 0/1 (port 0x303B bit 7)
    portPatternByte: 0, // 0..255
    status: 0, // bit 0 collision, bit 1 max sprites per line
  };
}

export function resetSpriteState(sprites) {
  sprites.attributes.fill(0);
  sprites.patterns.fill(0);
  sprites.nextRegIndex = 0;
  sprites.portSpriteIndex = 0;
  sprites.portAttrByte = 0;
  sprites.portPatternSlot = 0;
  sprites.portPatternHalf = 0;
  sprites.portPatternByte = 0;
  sprites.status = 0;
}

function attrOffset(index, byteIndex) {
  return (index & 0x7f) * SPRITE_ATTR_COUNT + (byteIndex & 0x07);
}

/** Read one sprite attribute byte (0..4). */
export function readSpriteAttribute(sprites, index, byteIndex) {
  return sprites.attributes[attrOffset(index, byteIndex)] & 0xff;
}

/** Write one sprite attribute byte (0..4). */
export function writeSpriteAttribute(sprites, index, byteIndex, value) {
  sprites.attributes[attrOffset(index, byteIndex)] = value & 0xff;
}

function spriteLockstep(nextRegs) {
  return (nextRegs[0x09] & 0x10) !== 0;
}

/** Port 0x303B write: resynchronise sprite attribute / pattern slot selectors. */
export function selectSpriteSlot(machine, value) {
  const sprites = machine.video.sprites;
  const v = value & 0xff;
  sprites.portSpriteIndex = v & 0x7f;
  sprites.portPatternSlot = v & 0x3f;
  sprites.portPatternHalf = (v >> 7) & 1;
  sprites.portAttrByte = 0;
  sprites.portPatternByte = 0;
  if (spriteLockstep(machine.nextRegs)) {
    sprites.nextRegIndex = v & 0x7f;
  }
}

/** Port 0x303B read: collides bit 0 / max-per-line bit 1; reading clears both. */
export function readSpriteStatus(sprites) {
  const status = sprites.status & (SPRITE_STATUS_COLLISION | SPRITE_STATUS_MAX);
  sprites.status = 0;
  return status;
}

/** Port xx57 write: stream sprite attribute bytes (4 or 5 per sprite). */
export function uploadSpriteAttributeByte(machine, value) {
  const sprites = machine.video.sprites;
  const v = value & 0xff;
  const index = sprites.portSpriteIndex & 0x7f;
  const byteIndex = sprites.portAttrByte;
  writeSpriteAttribute(sprites, index, byteIndex, v);
  if (byteIndex === 3) {
    if ((v & 0x40) !== 0) {
      sprites.portAttrByte = 4;
      return;
    }
  } else if (byteIndex < 4) {
    sprites.portAttrByte = byteIndex + 1;
    return;
  }
  sprites.portAttrByte = 0;
  sprites.portSpriteIndex = (index + 1) & 0x7f;
  if (spriteLockstep(machine.nextRegs)) {
    sprites.nextRegIndex = sprites.portSpriteIndex;
  }
}

/** Port xx5B write: stream pattern bytes through the 16 KiB pattern memory. */
export function uploadSpritePatternByte(machine, value) {
  const sprites = machine.video.sprites;
  const address =
    ((sprites.portPatternSlot & 0x3f) * 256 +
      sprites.portPatternHalf * 128 +
      sprites.portPatternByte) &
    0x3fff;
  sprites.patterns[address] = value & 0xff;
  sprites.portPatternByte += 1;
  if (sprites.portPatternByte >= 256) {
    sprites.portPatternByte = 0;
    sprites.portPatternSlot = (sprites.portPatternSlot + 1) & 0x3f;
  }
}

/** NextReg 0x34 write: select the sprite for NextReg 0x35-0x39 / 0x75-0x79. */
export function selectSpriteNextReg(machine, value) {
  const sprites = machine.video.sprites;
  const v = value & 0xff;
  sprites.nextRegIndex = v & 0x7f;
  if (spriteLockstep(machine.nextRegs)) {
    sprites.portSpriteIndex = v & 0x7f;
    sprites.portPatternSlot = v & 0x3f;
    sprites.portPatternHalf = (v >> 7) & 1;
    sprites.portAttrByte = 0;
    sprites.portPatternByte = 0;
  }
}

/** NextReg 0x35-0x39 / 0x75-0x79 write (byte index 0..4; increment selects next sprite). */
export function writeSpriteNextRegAttribute(machine, byteIndex, value, increment) {
  const sprites = machine.video.sprites;
  writeSpriteAttribute(sprites, sprites.nextRegIndex, byteIndex, value);
  if (increment) {
    sprites.nextRegIndex = (sprites.nextRegIndex + 1) & 0x7f;
    if (spriteLockstep(machine.nextRegs)) {
      sprites.portSpriteIndex = sprites.nextRegIndex;
      sprites.portAttrByte = 0;
    }
  }
}

function sign8(value) {
  const v = value & 0xff;
  return v >= 0x80 ? v - 0x100 : v;
}

/**
 * Resolve the 128-entry sprite table into concrete draw descriptors. Relative
 * sprites inherit the last anchor's position/visibility/H/T; composite relatives
 * keep their own orientation/scale and add signed offsets, unified relatives are
 * transformed (rotate, mirror, scale) by the anchor.
 */
export function resolveSprites(machine) {
  const sprites = machine.video.sprites;
  const resolved = new Array(SPRITE_COUNT);
  let anchor = null;
  for (let i = 0; i < SPRITE_COUNT; i += 1) {
    const base = i * SPRITE_ATTR_COUNT;
    const a0 = sprites.attributes[base] & 0xff;
    const a1 = sprites.attributes[base + 1] & 0xff;
    const a2 = sprites.attributes[base + 2] & 0xff;
    const a3 = sprites.attributes[base + 3] & 0xff;
    const extended = (a3 & 0x40) !== 0;
    const a4 = extended ? sprites.attributes[base + 4] & 0xff : 0;
    const visible = (a3 & 0x80) !== 0;
    const patternSlot = a3 & 0x3f;
    const relative = extended && (a4 & 0xc0) === 0x40;
    if (relative) {
      if (anchor === null) {
        resolved[i] = null;
        continue;
      }
      const composite = anchor.anchorT === 0;
      const xOff = sign8(a0);
      const yOff = sign8(a1);
      let rx;
      let ry;
      let rotate = (a2 >> 1) & 1;
      let xmirror = (a2 >> 3) & 1;
      let ymirror = (a2 >> 2) & 1;
      let xscale;
      let yscale;
      if (composite) {
        rx = (anchor.x + xOff) & 511;
        ry = (anchor.y + yOff) & 511;
        xscale = 1 << ((a4 >> 3) & 3);
        yscale = 1 << ((a4 >> 1) & 3);
      } else {
        let ox = xOff;
        let oy = yOff;
        if (anchor.rotate) {
          const nx = -oy;
          const ny = ox;
          ox = nx;
          oy = ny;
        }
        if (anchor.xmirror) ox = -ox;
        if (anchor.ymirror) oy = -oy;
        ox *= anchor.xscale;
        oy *= anchor.yscale;
        rx = (anchor.x + ox) & 511;
        ry = (anchor.y + oy) & 511;
        rotate ^= anchor.rotate;
        xmirror ^= anchor.xmirror;
        ymirror ^= anchor.ymirror;
        xscale = anchor.xscale;
        yscale = anchor.yscale;
      }
      let paletteOffset = (a2 >> 4) & 0x0f;
      if ((a2 & 0x01) !== 0) paletteOffset = (paletteOffset + anchor.paletteOffset) & 0x0f;
      let slot = patternSlot;
      if ((a4 & 0x01) !== 0) slot = (slot + anchor.patternSlot) & 0x3f;
      const h4 = anchor.h4;
      const n6 = h4 ? (a4 >> 5) & 1 : 0;
      resolved[i] = {
        relative: true,
        visible: anchor.visible && visible,
        x: rx,
        y: ry,
        paletteOffset,
        xmirror,
        ymirror,
        rotate,
        xscale,
        yscale,
        h4,
        n6,
        patternSlot: slot,
        anchorT: anchor.anchorT,
      };
      continue;
    }
    const h4 = (a4 & 0x80) !== 0;
    const n6 = h4 ? (a4 >> 6) & 1 : 0;
    const x = a0 | ((a2 & 0x01) << 8);
    const y = a1 | ((a4 & 0x01) << 8);
    const xscale = 1 << ((a4 >> 3) & 3);
    const yscale = 1 << ((a4 >> 1) & 3);
    const descriptor = {
      relative: false,
      visible,
      x,
      y,
      paletteOffset: (a2 >> 4) & 0x0f,
      xmirror: (a2 >> 3) & 1,
      ymirror: (a2 >> 2) & 1,
      rotate: (a2 >> 1) & 1,
      xscale,
      yscale,
      h4,
      n6,
      patternSlot,
      anchorT: (a4 >> 5) & 1,
    };
    resolved[i] = descriptor;
    anchor = descriptor;
  }
  return resolved;
}

/** Sprite-layer visibility window for global pixel (gx,gy), per 0x15 bits 1/5 and 0x19. */
export function spritePixelVisible(machine, gx, gy) {
  const nextRegs = machine.nextRegs;
  const overBorder = (nextRegs[0x15] & 0x02) !== 0;
  const clipWindow = machine.video.clips[1];
  if (!overBorder) {
    if (gx < 32 || gx > 287 || gy < 32 || gy > 223) return false;
    return (
      gx >= 32 + clipWindow.x1 &&
      gx <= 32 + clipWindow.x2 &&
      gy >= 32 + clipWindow.y1 &&
      gy <= 32 + clipWindow.y2
    );
  }
  if ((nextRegs[0x15] & 0x20) === 0) return true; // clip ignored over border
  return (
    gx >= clipWindow.x1 * 2 &&
    gx <= clipWindow.x2 * 2 + 1 &&
    gy >= clipWindow.y1 &&
    gy <= clipWindow.y2
  );
}

/** Pattern colour index at screen local (u,v) for a resolved sprite, or -1 transparent. */
export function spritePatternPixel(machine, d, u, v) {
  let x = d.xmirror ? 15 - u : u;
  let y = d.ymirror ? 15 - v : v;
  let sx;
  let sy;
  if (d.rotate) {
    sx = y;
    sy = 15 - x;
  } else {
    sx = x;
    sy = y;
  }
  const sprites = machine.video.sprites;
  const base = d.patternSlot * 256 + (d.n6 ? 128 : 0);
  const nextRegs = machine.nextRegs;
  if (d.h4) {
    const byte = sprites.patterns[base + sy * 8 + (sx >> 1)] & 0xff;
    const pixel = (sx & 1) === 0 ? byte >> 4 : byte & 0x0f;
    if (pixel === (nextRegs[0x4b] & 0x0f)) return -1;
    return ((d.paletteOffset & 0x0f) << 4) | pixel;
  }
  const byte = sprites.patterns[base + sy * 16 + sx] & 0xff;
  if (byte === (nextRegs[0x4b] & 0xff)) return -1;
  return (byte + ((d.paletteOffset & 0x0f) << 4)) & 0xff;
}

/**
 * Sample one resolved sprite at global pixel (gx,gy); returns its packed pattern
 * palette index, or -1 when hidden, out of range, clipped or transparent.
 */
export function sampleResolvedSprite(machine, d, gx, gy) {
  if (!d || !d.visible) return -1;
  if (!spritePixelVisible(machine, gx, gy)) return -1;
  const dx = (gx - d.x) & 511;
  const dy = (gy - d.y) & 511;
  if (dx >= 16 * d.xscale || dy >= 16 * d.yscale) return -1;
  const u = Math.floor(dx / d.xscale);
  const v = Math.floor(dy / d.yscale);
  return spritePatternPixel(machine, d, u, v);
}

/** Resolved sprites whose vertical span covers wide-area line gy (ignores visibility). */
export function spritesOnLine(resolved, gy) {
  const active = [];
  for (let i = 0; i < resolved.length; i += 1) {
    const d = resolved[i];
    if (!d) continue;
    const dy = (gy - d.y) & 511;
    if (dy < 16 * d.yscale) active.push(i);
  }
  return active;
}

/**
 * Sample the sprite layer at global pixel (gx,gy). `resolved` and `active` may be
 * supplied by a caller doing whole-line rendering; otherwise they are derived.
 * Returns `{ colour, index }` for the topmost opaque sprite or null.
 * Updates collision / max-per-line status flags when `trackStatus` is true.
 */
export function sampleSpritesPixel(machine, gx, gy, options = {}) {
  const nextRegs = machine.nextRegs;
  const enabled = (nextRegs[0x15] & 0x01) !== 0;
  const trackStatus = options.trackStatus !== false;
  if (!enabled && !trackStatus) return null;
  const resolved = options.resolved ?? resolveSprites(machine);
  const active = options.active ?? spritesOnLine(resolved, gy);
  const flip = (nextRegs[0x15] & 0x40) !== 0;
  let firstIndex = -1;
  let lastIndex = -1;
  let firstPixel = -1;
  let lastPixel = -1;
  let opaqueCount = 0;
  if (!enabled) {
    // The sprite engine keeps writing its line buffer (and counting collisions)
    // while the layer output is switched off.
    for (const index of active) {
      if (sampleResolvedSprite(machine, resolved[index], gx, gy) >= 0) {
        opaqueCount += 1;
        if (opaqueCount >= 2) {
          machine.video.sprites.status |= SPRITE_STATUS_COLLISION;
          break;
        }
      }
    }
    return null;
  }
  for (const index of active) {
    const pixel = sampleResolvedSprite(machine, resolved[index], gx, gy);
    if (pixel < 0) continue;
    opaqueCount += 1;
    if (firstIndex < 0) {
      firstIndex = index;
      firstPixel = pixel;
    }
    lastIndex = index;
    lastPixel = pixel;
    if (!trackStatus && flip) break;
  }
  if (trackStatus && opaqueCount >= 2) {
    machine.video.sprites.status |= SPRITE_STATUS_COLLISION;
  }
  const topPixel = flip ? firstPixel : lastPixel;
  const topIndex = flip ? firstIndex : lastIndex;
  if (topIndex < 0 || topPixel < 0) return null;
  const palette = paletteEntry(machine.video, machine.nextRegs, "sprites", topPixel);
  return { colour: paletteEntryColour(palette), index: topPixel };
}
