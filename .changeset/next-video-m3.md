---
"@zx-vibes/machine": minor
"@zx-vibes/toolkit": minor
---

Add the ZX Spectrum Next M3 video slice and wire it into screen rendering (ADR-0035).

- `@zx-vibes/machine`: Next palette RAM and 0x40/0x41/0x43/0x44 protocol (8-bit
  RRRGGGBB expansion, 9-bit RRRGGGBBB + Layer 2 priority bit, auto-increment and
  two-write reset), clip windows and 0x1C index control, standard ULA + ULANext
  rendering from bank 5/7 with flash and transparency, Layer 2 256x192x8bpp /
  320x256x8bpp / 640x256x4bpp with toroidal scroll, scaled clip windows, palette
  offset, transparency and priority, the ULA/Layer 2 priority/mixing compositor,
  fallback colour, border palette, `applyNexLoaderDefaults` and
  `renderNextFrame` (256x192 RGBA active window).
- `@zx-vibes/toolkit`: profile-aware screen capture/rendering for `zxnext`
  (`screen --png/--base64/--diff`, `run --screenshot [--border]`, `verify`,
  MCP `zx_screen`, preview player border/display, Next `screenDiff` snapshots),
  Next ULA bank 5/7 capture for OCR/attrs, and nexload video defaults on
  direct-boot/`.nex` load.
