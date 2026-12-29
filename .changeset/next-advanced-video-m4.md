---
"@zx-vibes/machine": minor
"@zx-vibes/toolkit": minor
---

Add the ZX Spectrum Next M4 advanced-video slice and wire it into the toolkit (ADR-0036).

- `@zx-vibes/machine`: 128 hardware sprites with NextReg/port attribute and
  pattern upload, 4/8-bit patterns, scaling, rotate-then-mirror, palette offset,
  transparency, relative composite/unified anchors, clip/over-border and
  collision/max status; hardware tilemap with 40/80 columns, attrs/no attrs,
  text mode, 256/512 tiles, transforms, scroll, clip, palettes and bank-7 wrap;
  ULA/LoRes/Timex + tilemap mixed into U with six sprite/Layer 2/U orders,
  stencil, blending modes 6/7 and Layer 2 priority colours; LoRes/Radastan and
  Timex screen 1/hi-colour/hi-res; Layer 2 port 0x123B paging; copper (0x60-0x63
  upload, modes, WAIT/MOVE); frame and raster line interrupts with active line
  and 0x64 offset registers; per-scanline raster snapshots for compositor
  rendering.
- `@zx-vibes/toolkit`: Next screen rendering now includes the M4 layers and
  raster line splits (CLI screen/run screenshot/verify/MCP/preview), run and
  preview frame loops accept multiple interrupt windows and advance the video
  timeline, and `.zxstate` v2 persists sprite, copper, raster and paging state
  (backward compatible with M3 v2 state). ULA+ remains deferred.
