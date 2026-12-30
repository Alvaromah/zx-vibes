# ZX Spectrum Next Advanced Video (M4 slice)

Status: M4 slice. Normative reference for the Next sprites, hardware tilemap,
copper, raster line interrupts, LoRes/Radastan, Timex modes, Layer 2 port 0x123B
paging and the M4 compositor implemented by `@zx-vibes/machine`
(dna/domain/next-advanced-video.md, ADR-0036). The M3 video basics (palettes,
clip windows, ULA/ULANext, Layer 2, base compositor) are in `next-video.md`.

## Sprites

<!-- provenance: next-spec -->
- [id: NEXT-ADV-SPRITE-001] There are 128 sprites with five attribute bytes each
  (byte 0 X LSB, byte 1 Y LSB, byte 2 palette offset bits 7-4 / X mirror bit 3 /
  Y mirror bit 2 / rotate bit 1 / X8 or relative PR bit 0, byte 3 visible bit 7 /
  E bit 6 / pattern N5-N0, byte 4 H bit 7 / N6 bit 6 / T bit 5 / X scale bits
  4-3 / Y scale bits 2-1 / Y8 or relative PO bit 0). With E=0 byte 4 is treated
  as zero and the sprite is an 8-bit anchor. Pattern memory is 16 KiB: 8-bit
  patterns are 256-byte slots (64 slots, pattern byte = slot*256 + y*16 + x);
  4-bit patterns are 128 bytes per half-slot (pattern address = slot*256 +
  N6*128 + y*8 + x/2, high nibble left), giving 128 4-bit patterns. Scale is
  1/2/4/8 per axis. Rotation is applied before mirroring (forward rotate 90
  clockwise: (u,v) -> (15-v,u), then X mirror x -> 15-x, Y mirror y -> 15-y).
  The transparency index is NextReg 0x4B (full byte for 8-bit patterns, low
  nibble for 4-bit) and is tested before the 4-bit palette offset is added
  (8-bit: `(pixel + (offset<<4)) & 0xff`; 4-bit: `(offset<<4) | pixel`). The
  sprite palette is selected by NextReg 0x43 bit 3.

<!-- provenance: next-spec -->
- [id: NEXT-ADV-SPRITE-PORTS-001] Port 0x303B selects sprite/pattern slots:
  bits 6-0 select sprite 0-127 and pattern slot bits 5-0 (bit 7 adds 128 bytes
  to the pattern address) and reading it returns bit 0 collision / bit 1
  max-sprites-per-line, clearing both. Port xx57 streams attribute bytes (four
  bytes, or five when byte 3 bit 6 is set) and advances the sprite index after
  the last byte. Port xx5B streams pattern bytes through 16 KiB and advances the
  pattern slot after 256 bytes. NextReg 0x34 selects the sprite for NextRegs
  0x35-0x39 (write attributes 0-4 without increment) and 0x75-0x79 (write then
  increment the sprite index). With NextReg 0x09 bit 4 set, 0x34 and port
  0x303B operate in lockstep and port increments propagate to the NextReg
  index; otherwise they are independent.

<!-- provenance: next-spec -->
- [id: NEXT-ADV-SPRITE-SPACE-001] Sprite coordinates are 9-bit X/Y in 0-511 and
  wrap modulo 512 in a 320x256 sprite space; the ULA display area is sprite
  coordinates (32,32)..(287,223). Sprites draw at 1x..8x (each pattern dot
  repeated) over 16 xscale by 16 yscale pixels. Sprite output is enabled by
  NextReg 0x15 bit 0. Without over-border (0x15 bit 1 clear) only the display
  area and the clip window (0x19) offset to (32,32) apply; with over-border and
  clip-over-border (0x15 bit 5) clear the whole 320x256 is visible; with both
  set the clip window uses wide-area coordinates with X doubled
  (`2*X1..2*X2+1`, Y direct).

<!-- provenance: next-spec -->
- [id: NEXT-ADV-SPRITE-RELATIVE-001] A sprite with E=1 and byte 4 bits 7-6 =
  `01` is relative to the last preceding anchor (every non-relative sprite).
  Relatives have signed 8-bit X/Y offsets, visible = anchor.visible AND
  relative.visible, inherit the anchor's H (4/8-bit), optionally add the
  anchor's palette offset (byte 2 bit 0 PR) and pattern slot (byte 4 bit 0 PO,
  modulo 64), and use the anchor's T bit to choose composite (T=0: offset
  position, own rotation/mirror/scale) or unified (T=1: anchor rotation/mirror
  transform the offsets, offsets are scaled by anchor scale, rotation/mirror
  bits XOR with the anchor and scale comes from the anchor).

<!-- provenance: next-spec -->
- [id: NEXT-ADV-SPRITE-PRIORITY-001] The sprite engine processes sprites
  0..127; normally a later sprite is on top (sprite 127 topmost), and NextReg
  0x15 bit 6 flips priority so the first write wins (sprite 0 topmost). Sprite
  transparency is decided by 0x4B, then the sprite palette lookup. The compositor
  treats the sprites as layer S in the NextReg 0x15 priority orders.

<!-- provenance: decision:ADR-0036 -->
- [id: NEXT-ADV-SPRITE-STATUS-001] Collision status (port 0x303B read bit 0) is
  set when two opaque sprite pixels overlap while the compositor renders the
  active 256x192 window; bit 1 is set when more than 100 sprite rows cover a
  rendered scanline. The hardware sprite engine's per-scanline time budget is
  not cycle-modeled; status flags are updated by `renderNextFrame` (and direct
  `sampleSpritesPixel` calls with status tracking enabled) and cleared by
  reading port 0x303B.

## Tilemap

<!-- provenance: next-spec -->
- [id: NEXT-ADV-TILEMAP-001] The tilemap is enabled by NextReg 0x6B bit 7. Its
  map base is `(0x6E & 0x3f) << 8` in bank 5 or the first 8 KiB of bank 7
  (0x6E bit 7, addresses wrap modulo 8 KiB); tile definitions base is
  `(0x6F & 0x3f) << 8` in bank 5 or bank 7 (0x6F bit 7), wrapping modulo 16
  KiB / 8 KiB. The map is 40x32 cells (80x32 when 0x6B bit 6) over the 320x256
  wide area (640x256 half-width columns in 80-column mode), with two-byte
  entries (tile number, attribute) or one-byte entries when 0x6B bit 5 is set
  (attribute from 0x6C). Bit 1 selects 512-tile mode where attribute bit 0 is
  the ninth tile-number bit. Normal tiles are 32 bytes (8x8 4-bit pixels, high
  nibble left); text mode (0x6B bit 3) uses 8-byte 1-bit tiles (MSB left). In
  16-colour mode the attribute high nibble is the palette offset, bits 3/2/1
  are X mirror/Y mirror/rotate (rotate 90 clockwise then mirror), and bit 0
  means ULA over tilemap (unless 512-tile mode). In text mode bits 7-1 form a
  7-bit palette offset: index = `(attr & 0xfe) | pixelBit`. Tilemap palette is
  bank 3 or bank 7 selected by 0x6B bit 4. 16-colour transparency compares the
  4-bit pixel with the low nibble of 0x4C; text mode compares the palette
  colour's high 8 bits with 0x14. X scroll is 9-bit (0x30 + 0x2F bits 1-0) and
  Y scroll is 0x31; both wrap toroidally at 320/640 x 256. The tilemap clip
  window (0x1B) uses wide-area coordinates with X doubled in 40-column mode or
  quadrupled in 80-column mode. In 80-column mode a 14 MHz dot is sampled for
  the 256x192 output using the left half-width column (`half=0`), with the
  right column available through `sampleTilemapPixel(..., half=1)`.

<!-- provenance: next-spec -->
- [id: NEXT-ADV-TILEMAP-PRIORITY-001] The ULA/LoRes/Timex picture and the
  tilemap are mixed into the combined U layer before layer priority: a tile with
  attribute bit 0 clear (tile above ULA) wins over the ULA, bit 0 set puts the
  ULA above the tile; NextReg 0x6B bit 0 overrides every tile and puts the whole
  tilemap on top. In 512-tile mode attribute bit 0 is the tile-number bit, so
  tiles are below the ULA unless 0x6B bit 0 is set. In stencil mode (NextReg
  0x68 bit 0) with both ULA and tilemap switched on, U is opaque only where both
  are opaque and its colour is the bitwise AND of the two 9-bit colours.

## Compositor M4

<!-- provenance: next-spec -->
- [id: NEXT-ADV-COMPOSITE-001] Stage 1 combines ULA/LoRes/Timex and tilemap as
  above into U. Stage 2 applies NextReg 0x15 bits 4-2: orders 000 SLU, 001 LSU,
  010 SUL, 011 LUS, 100 USL, 101 ULS pick the first opaque of S (sprites), L
  (Layer 2) and U (top first); 110/111 blend. A non-transparent Layer 2 pixel
  whose palette entry has priority bit 7 moves above every layer in every mode.
  In blend modes (6 = add per-channel clamped 0..7, 7 = add minus 5 clamped
  0..7), the blend source is selected by NextReg 0x68 bits 6-5 (`00` ULA,
  `10` ULA/tilemap mix, `11` tilemap, `01` no source); Layer 2 is blended with
  that source only where Layer 2 is opaque (where the source is transparent
  Layer 2 is unchanged; where Layer 2 is transparent the source is not shown).
  The non-source layer and sprites are ordered by the tile priority; the
  blended Layer 2 sits at the bottom. A Layer 2 priority pixel shows its blended
  colour on top. If every layer is transparent, NextReg 0x4A (RRRGGGBB) is
  shown.

<!-- provenance: decision:ADR-0036 -->
- [id: NEXT-ADV-COMPOSITE-BORDER-001] `renderNextFrame` renders the fixed
  256x192 active window (global (32,32)..(287,223)); sprites and tilemap pixels
  outside that window (over-border area) are only observable through the
  `sampleSpritesPixel`/`sampleTilemapPixel` APIs, not in the 256x192 framebuffer.
  The ULA border colour remains available through `nextBorderRgb`.

## LoRes / Radastan

<!-- provenance: next-spec -->
- [id: NEXT-ADV-LORES-001] LoRes is enabled by NextReg 0x15 bit 7 and replaces
  the ULA picture in the display area, sharing the ULA palette (0x43 bit 1),
  ULA clip window (0x1A), global transparency (0x14), border, ULANext/ULA+
  bypass and ULA disable (0x68 bit 7). LoRes is 128x96 pixels scaled 2x2 dots
  across 256x192, with X scroll 0x32 and Y scroll 0x33 wrapping at 256x192 dots.
  256-colour LoRes uses one byte per pixel, row-major, first 48 rows at bank 5
  offset 0x0000 (6 KiB) and second 48 rows at 0x2000 (6 KiB); the palette index
  adds NextReg 0x6A bits 3-0 to the byte's high nibble. Radastan mode (0x6A bit
  5) is 128x96x4: two pixels per byte (high nibble left), 64 bytes per row in a
  single 6 KiB block at bank 5 offset 0x0000 or 0x2000 selected by the XOR of
  0x6A bit 4 and port 0xFF bit 0 (0x69 bit 0); the palette index is
  `(0x6A offset << 4) | nibble`.

## Timex modes

<!-- provenance: next-spec -->
- [id: NEXT-ADV-TIMEX-001] NextReg 0x69 bits 5-0 alias port 0xFF bits 5-0 and
  port 0xFF even/odd low byte 0xFF writes update that shared state (bit 6
  latches interrupt disable until reset; bit 7 ignored). ULA shadow (0x69 bit 6
  / port 0x7FFD bit 3) takes priority over Timex extended modes. Mode 1
  (screen 1) reads the bitmap from bank 5 offset +0x2000 while attributes stay
  at 0x1800. Mode 2 (hi-colour) reads each line's attributes from bank 5 offset
  0x2000 + the interleaved display byte offset. Mode 6 (hi-res) is 512x192:
  64 byte columns alternate between bitmap 0 (bank 5 offset 0) and bitmap 1
  (bank 5 offset 0x2000), with logical Spectrum column = byteColumn >> 1; the
  attribute byte is synthesized as `0x40 | ((~portFF[5:3]) & 7) << 3 | portFF[5:3]`
  (bright set, ink from port bits 3-5, paper complement) and the border uses the
  bright paper/complement colour (or the ULANext paper index for hi-res). In the
  256x192 output, hi-res samples the left half-width pixel by default (`half=0`),
  with `half=1` available on `renderUlaPixel`.

## Layer 2 access port 0x123B

<!-- provenance: next-spec -->
- [id: NEXT-ADV-PAGING-001] Port 0x123B (read returns the last written value;
  bit 4 = 0 configuration) bits 7-6 select the Layer 2 third (0/1/2 = one 16K
  region at 0x0000-0x3FFF; 3 = first 48K at 0x0000-0xBFFF), bit 3 selects the
  shadow base bank 0x13 instead of displayed bank 0x12, bit 2 enables mapping
  for CPU memory reads, bit 0 enables mapping for CPU memory writes, and bit 1
  mirrors Layer 2 visibility in NextReg 0x69 bit 7. A write with bit 4 set
  updates only the 3-bit relative bank offset (bits 2-0) applied to the mapped
  Layer 2 banks, preserving the last bit-4-clear configuration. Layer 2
  displayed data always comes from NextReg 0x12. Reads/writes in the mapped
  range bypass the normal MMU mapping; the display layer is unaffected by the
  shadow mapping.

## Raster timeline and interrupts

<!-- provenance: decision:ADR-0036 -->
- [id: NEXT-ADV-RASTER-001] The Next profile uses the 48K timing shape: 312
  lines x 448 dots (224 base T-states per line, 69,888 base T-states per frame,
  139,776 dots per frame), with the wide area at frame lines 32..287 and the ULA
  display area at frame lines 64..255. Line numbers are
  `(frameLine - 64 + 0x64 offset) mod 312`; a 0x64 write is latched into the
  effective offset when the beam enters frame line 64 (display row 0). Active
  line registers 0x1E (bit 8) and 0x1F (low 8 bits) read that line number.
  Video dots advance independently of CPU turbo: each CPU T-state advances
  2/multiplier dots.

<!-- provenance: next-spec -->
- [id: NEXT-ADV-INT-001] NextReg 0x22 bit 2 disables the frame interrupt
  (window 0..32 base T-states at the start of the frame, scaled by the turbo
  multiplier); bit 1 enables the line interrupt and bit 0 is bit 8 of the line
  value (LSB in 0x23). The line interrupt window is the last 32 base T-states
  before the target frame line, whose frame line is
  `(lineValue + 64 - offset) mod 312`; line values >= 312 never trigger. Reading
  0x22 returns bits 2-0 plus bit 7 reflecting whether the interrupt signal is
  active at the current machine clock. Port 0xFF bit 6 latches a Timex
  interrupt disable until reset (NextReg 0x69 bit 6 is ULA shadow, not this
  latch). Frame and line interrupt
  windows can each be accepted once per active window at instruction boundaries.

<!-- provenance: decision:ADR-0036 -->
- [id: NEXT-ADV-COPPER-001] The copper has 2 KiB byte-addressed instruction
  memory (1024 16-bit instructions, high byte at even address). NextReg 0x60
  writes one byte and increments the 11-bit address; 0x61 writes the low 8 bits
  of the address; 0x62 holds control mode bits 7-6 and address bits 10-8 in
  bits 2-0 (reading returns the current mode and address high bits); 0x63
  takes a high byte then a low byte and commits the 16-bit instruction at once
  on the second write, incrementing the address after each write. Instructions:
  WAIT `1hhhhhhv vvvvvvvv` (line v 0-511, horizontal h 0-63, matched at dot
  >= h*8; HALT = 0xFFFF = WAIT 511,63), MOVE `0rrrrrrr vvvvvvvv` (write v to
  NextReg 0x00-0x7F; register 0 is NOP), NOOP = 0x0000. Control modes 00 stop,
  01 reset CPC to 0 and start, 10 resume CPC, 11 reset CPC and start plus reset
  CPC to 0 at line number 0 each frame. Writing the same control mode only
  updates the address high bits. Copper time is evaluated on the video-dot
  timeline using the same line numbering as the line interrupt, with WAIT
  compared against line equality and dot >= h*8; moves execute through the
  normal NextReg write path higher in priority than the CPU.

<!-- provenance: decision:ADR-0036 -->
- [id: NEXT-ADV-SNAPSHOT-001] At the start of each display scanline (frame lines
  64..255) the timeline snapshots NextRegs, palette RAM, clip windows, sprite
  attributes and the border. `renderNextFrame` renders each output line with
  that line's snapshot when available, so copper palette/register/sprite
  changes and line-interrupt handler changes split the screen per scanline.
  Tilemap/Layer 2/pattern memory and other RAM contents remain shared (final
  state), and a change made mid-line takes effect on the next line's snapshot.
  Meshed line snapshots are not serialized in `.zxstate`.

<!-- provenance: decision:ADR-0036 -->
- [id: NEXT-ADV-LIMITS-001] ULA+ (0x68 bit 3 and ports 0xBF3B/0xFF3B) remains
  deferred; the hardware sprite line-buffer time budget and exact per-dot
  copper 28 MHz timing are approximated as described in the claims above;
  border-area sprites/tilemap outside the 256x192 framebuffer are sampling-API
  only; `.zxstate` v2 persists M4 video state (sprites/copper/raster fields)
  but not the raster-line snapshot buffer.
