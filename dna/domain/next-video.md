# ZX Spectrum Next Video (M3 slice)

Status: M3 slice. Normative reference for the Next video features implemented by
`@zx-vibes/machine` (`NextMachine`, `renderNextFrame`) and surfaced by the
toolkit's `screen`/`run --screenshot`/`verify`/MCP `zx_screen`/preview paths.
M3 covers palettes, clip windows, standard ULA + ULANext, Layer 2 in all three
core-3.0.6 modes, the Layer 2/ULA compositor, border colour and the direct-boot
video defaults. Sprites, Tilemap, LoRes, Timex modes, ULA+, copper, raster
interrupts and Layer 2 port paging are later slices.

## Palettes and colour

<!-- provenance: next-spec -->
- [id: NEXT-VIDEO-PALETTE-001] Palette RAM has 8 hardware palettes of 256 entries
  (ULA 1st/2nd, Layer 2 1st/2nd, Sprites 1st/2nd, Tilemap 1st/2nd), selected for
  writes/reads by NextReg 0x43 bits 6-4. Each entry is a 9-bit RRRGGGBBB colour
  plus the Layer 2 priority flag (bit 7 of the second 0x44 write byte). NextReg
  0x40 selects the entry index; 0x41 writes an 8-bit RRRGGGBB colour; 0x44 takes
  two writes (RRRGGGBB first, then P000000B where bit 0 is the third blue bit and
  bit 7 the priority flag). 0x41 and completed 0x44 writes auto-increment the
  index unless 0x43 bit 7 is set. Writing 0x40, 0x41 or 0x43 resets the pending
  0x44 pair. Reading 0x41/0x44 returns the last 8-bit/second byte, without
  incrementing; reading 0x40 returns the current index.

<!-- provenance: next-spec -->
- [id: NEXT-VIDEO-PALETTE-8-001] An 8-bit RRRGGGBB write expands to 9-bit
  RRRGGGBBB by generating the missing blue LSB as the OR of the two blue bits:
  `blue3 = (BB << 1) | (B1 | B0)`.

<!-- provenance: decision:ADR-0035 -->
- [id: NEXT-VIDEO-RGB8-001] The render policy maps each 9-bit RRRGGGBBB channel
  (0..7) to 8-bit via `round(channel * 255 / 7)` (the wiki's linear scaling).

<!-- provenance: decision:ADR-0035 -->
- [id: NEXT-VIDEO-PALETTE-DEFAULT-001] Hardware palette RAM powers up all-zero;
  because the direct-boot profile runs no NextZXOS/nexload ROM, reset seeds the
  nexload default palettes: ULA first palette = the 16-byte nexload
  `DefaultPalette` table repeated 256 times, Layer 2 first and Sprites first =
  identity `RRRGGGBB = index`. Other palette banks are zero. Entry 11 of the
  nexload table is `0xE7` (not the transparency colour `0xE3`).

## Video NextRegs, clips and boot defaults

<!-- provenance: next-spec -->
- [id: NEXT-VIDEO-RESET-001] NextReg soft-reset values: `0x12=8`, `0x13=11`,
  `0x14=0xE3`, `0x15=0`, `0x16=0`, `0x17=0`, `0x40=0`, `0x42=0x07`, `0x43=0`,
  `0x4A=0xE3`, `0x4B=0xE3`, `0x4C=0x0F`, `0x68=0`, `0x69=0`, `0x70=0`, `0x71=0`.
  Layer 2 and ULA clip windows reset to `[0,255,0,191]`, the tilemap clip to
  `[0,159,0,255]`, and all clip coordinate pointers to 0.

<!-- provenance: next-spec -->
- [id: NEXT-VIDEO-CLIPS-001] Four clip windows (0x18 Layer 2, 0x19 Sprites, 0x1A
  ULA, 0x1B Tilemap) each hold coordinates X1, X2, Y1, Y2. Writing the register
  sets the current coordinate then advances that window's pointer 0→1→2→3→0;
  reading returns the current coordinate without advancing. NextReg 0x1C reads
  the four pointers (tilemap bits 7-6, ULA 5-4, sprites 3-2, Layer 2 1-0) and
  writing bits 3..0 resets the respective pointer to 0. Clip windows are
  inclusive; coordinates outside a window are transparent. Layer 2 X clip
  coordinates are doubled in 320×256 mode and quadrupled in 640×256 mode.

<!-- provenance: decision:ADR-0035 -->
- [id: NEXT-VIDEO-NEXLOAD-001] `applyNexLoaderDefaults(machine)` reproduces the
  nexload boot block for `.nex` files with `preserveNextRegs=0` (and for the
  toolkit's direct-boot Next profile): `0x12=9`, `0x13=12`, `0x14=0xE3`,
  `0x15=1`, `0x16=0`, `0x17=0`, `0x40=0`, `0x42=0x0F`, `0x43=0x20`,
  `0x4A=0`, `0x4B=0xE3`, `0x4C=0x0F`, `0x68=0`, `0x69=0`, `0x70=0`, `0x71=0`,
  default clip windows and the default palettes above.

## ULA / ULANext layer

<!-- provenance: next-spec -->
- [id: NEXT-VIDEO-ULA-001] The ULA reads its 6 KiB bitmap + 768-byte attributes
  from 16K bank 5 by default, or bank 7 when ULA shadow display is enabled
  (NextReg 0x69 bit 6, mirrored by port 0x7FFD bit 3). Standard ULA output maps
  INK to palette indices 0-7, BRIGHT INK 8-15, PAPER 16-23 and BRIGHT PAPER
  24-31; border uses paper index `16 + border`. The bitmap is MSB-leftmost, the
  attribute cell is 8×8, and FLASH swaps ink/paper when `flashPhase(frame)` is
  odd. ULA output is transparent when disabled (0x68 bit 7), outside the ULA
  clip window, or when the mapped palette colour's high 8 bits equal NextReg
  0x14.

<!-- provenance: next-spec -->
- [id: NEXT-VIDEO-ULANEXT-001] With NextReg 0x43 bit 0 set, ULANext maps INK to
  `attr & format` (NextReg 0x42) and PAPER to `0x80 | (attr >> inkBits)` where
  `inkBits = log2(format + 1)` for valid masks 1/3/7/15/31/63/127; mask 0xFF
  and invalid masks take PAPER and border from the NextReg 0x4A fallback colour
  (invalid masks still mask INK by `format`). FLASH and BRIGHT are ignored; the
  border index is `0x80 | border` for valid non-0xFF masks.

<!-- provenance: decision:ADR-0036 -->
- [id: NEXT-VIDEO-ULA-LIMITS-001] M3 implemented standard ULA and ULANext;
  M4 adds LoRes/Radastan, Timex screen 1 / hi-colour / hi-res and ULA shadow
  priority per `next-advanced-video.md`. ULA+ (0x68 bit 3 and ports
  0xBF3B/0xFF3B) and half-pixel ULA scrolling remain deferred; 0x68 bit 2 is
  stored without effect.

## Layer 2

<!-- provenance: next-spec -->
- [id: NEXT-VIDEO-LAYER2-001] Layer 2 is visible when NextReg 0x69 bit 7 is set
  (mirrored by port 0x123B bit 1). Its mode is `0x70` bits 5-4: `00` =
  256×192×8bpp at global coordinates (32,32)..(287,223), linear memory
  `y*256+x` over 3 consecutive banks from NextReg 0x12; `01` = 320×256×8bpp at
  global (0,0)..(319,255), transposed memory `x*256+y` over 5 banks; `10` =
  640×256×4bpp, transposed bytes `(column >> 1)*256 + y`, high nibble left /
  low nibble right, over 5 banks. `0x70` low nibble is added to the top 4 bits
  of an 8bpp pixel (or forms the top 4 bits of a 4bpp pixel). Palette entry is
  taken from the active Layer 2 palette (0x43 bit 2); colours whose high 8 bits
  equal 0x14 are transparent. Bit 7 of a 0x44-written palette entry raises that
  pixel above all layers. Reading a byte outside banks 0..111 returns 0.

<!-- provenance: next-spec -->
- [id: NEXT-VIDEO-LAYER2-SCROLL-001] Layer 2 scroll is toroidal: the displayed
  coordinate plus the scroll offset (mod the mode's width/height) selects the
  source pixel. `0x16` is the X LSB and `0x71` bit 0 the ninth X bit (valid
  0..319 in 320/640 modes); `0x17` is Y. In 640×256×4bpp each X scroll unit
  shifts two half-width pixel columns (source column = (column + 2*scroll) mod
  640).

<!-- provenance: next-spec -->
- [id: NEXT-VIDEO-LAYER2-CLIP-001] Layer 2 clipping uses window 0 (0x18) in the
  mode's local coordinates: 256×192 compares local x/y directly; 320×256
  doubles X (`2*X1 .. 2*X2+1`); 640×256 quadruples X (`4*X1 .. 4*X2+3`); Y is
  always direct. Clipped/outside pixels are transparent.

<!-- provenance: decision:ADR-0036 -->
- [id: NEXT-VIDEO-LAYER2-PAGING-001] M3 implemented Layer 2 visibility and the
  0x12/0x13 bank state; M4 implements the port 0x123B read/write paging window
  (bits 0, 2, 3, 4 and 6-7) per `NEXT-ADV-PAGING-001`.

## Compositor, frame and border

<!-- provenance: next-spec -->
- [id: NEXT-VIDEO-COMPOSITE-001] The compositor evaluates the ULA and Layer 2
  layers per pixel using NextReg 0x15 bits 4-2. With sprites and tilemap absent,
  priorities 000/001/011 place Layer 2 above ULA and 010/100/101 place ULA
  above Layer 2. Modes 110/111 blend the present ULA and Layer 2 colours per
  3-bit channel (sum clamped to 0..7 for 110; sum minus 5 clamped for 111) and
  use the other layer unchanged when one is transparent. A Layer 2 priority
  bit wins over every other layer, including in blending modes. If both layers
  are transparent the NextReg 0x4A fallback colour (expanded via the RRRGGGBB
  rule) is shown.

<!-- provenance: decision:ADR-0035 -->
- [id: NEXT-VIDEO-FRAME-001] `renderNextFrame(machine, { frame = 0 })` renders a
  256×192 RGBA framebuffer corresponding to the standard Next active window at
  global coordinates (32,32)..(287,223). 256×192 Layer 2 maps directly; 320×256
  is cropped to that window; 640×256×4bpp is rendered at the window's global
  pixel width by sampling the left half-width pixel of each global column (the
  right half is sampled by `sampleLayer2Pixel(..., half=1)` and covered by the
  conformance fixtures). FLASH phase defaults to frame 0 for deterministic
  screenshots.

<!-- provenance: next-spec -->
- [id: NEXT-VIDEO-BORDER-001] Port 0xFE writes on even ports set the 0..7 border
  colour; the Next hardware reset border is black (0). `nextBorderRgb` resolves
  the border through the active ULA palette (paper index 16+colour in standard
  ULA, 128+colour in ULANext, fallback for full-ink/invalid ULANext), and the
  bordered screenshot path uses that 8-entry border palette.

<!-- provenance: decision:ADR-0035 -->
- [id: NEXT-VIDEO-TOOLKIT-001] The toolkit is profile-aware: `readScreenImage`
  reads the 6912-byte ULA image from bank 5/7 for `zxnext`; `renderMachineScreen`
  calls `renderNextFrame` for `zxnext` and the 48K ULA renderer otherwise;
  `screen --png/--base64/--diff`, `run --screenshot`, `verify`, MCP `zx_screen`,
  the preview player and Next `screenDiff` snapshots use that path. OCR and
  `--attrs` continue to read the ULA bitmap/attributes; text rendered only by
  Layer 2 is not OCR'd.

<!-- provenance: decision:ADR-0035 -->
- [id: NEXT-VIDEO-STATE-001] `.zxstate` v2 persists the Next video state
  (palette RAM as 16-bit little-endian base64, palette index/pending pair/last
  readback bytes, four clip windows and pointers, port 0x123B/0x7FFD aliases, and
  the machine border) so `run --state` followed by `screen --state` renders the
  same frame; older v2 files without `machine.video` load with reset palettes and
  clip windows.

<!-- provenance: decision:ADR-0036 -->
- [id: NEXT-VIDEO-LAYERS-LATER-001] M3 treated sprites (0x15 bits 0/1/6/7,
  0x4B, sprite palette), Tilemap (0x6B..0x6F, 0x4C), LoRes, copper and raster
  line interrupts as absent; M4 implements them per `next-advanced-video.md`.
  Audio/DMA and ULA+ remain later slices.
