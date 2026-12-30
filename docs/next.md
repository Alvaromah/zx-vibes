# ZX Spectrum Next in zx-vibes

`zx-vibes` supports the ZX Spectrum Next as an **opt-in machine profile**
(`--machine zxnext`, alias `next`), alongside the default 48K profile. The 48K
profile and all existing 48K projects keep working unchanged; Next is additive.
The normative detail lives in the DNA (`dna/domain/z80n-opcodes.md`,
`dna/domain/next-machine.md`, `dna/domain/nex-format.md`,
`dna/domain/next-video.md`, `dna/domain/next-advanced-video.md`,
`dna/domain/next-audio.md`) and the decisions ADR-0033 to ADR-0038.

No NextZXOS ROM is shipped (copyright); the Next profile is **direct boot**
only. `.nex` loading screens are skipped and the toolkit applies the `nexload`
boot defaults (MMU/video/sprites/copper state, palettes, Layer 2 bank 9).

## Quick start

```bash
# Start a fresh Next project (config machine zxnext, Z80N/Next starter):
zxs new my-next --template next
cd my-next && zxs verify --json

# In a project using zxnext (zx.config.json {"machine":"zxnext"}):
zxs build --json                 # assembles with Z80N target
zxs build --nex --json           # emits a .nex V1.2 image
zxs state reset --state .zxs/state.zxstate
zxs run --state .zxs/state.zxstate --frames 300 --json
zxs run --screenshot shot.png --border --json
zxs run --wav next.wav --frames 120 --json   # stereo 16-bit Next mixer capture
zxs screen --png screen.png --state .zxs/state.zxstate

# Start from a bare Next machine (no project yet):
zxs screen --machine zxnext --png blank.png
zxs run --machine zxnext --nex program.nex --frames 120 --json
zxs preview --blank --machine zxnext
zxs preview program.nex
```

Raw Z80N assembly with the standalone assembler:

```bash
zxasm assemble src/main.asm --target z80n --out-dir build
zxasm disasm build/main.bin --target z80n --org 0x8000 --count 32
```

Machine selection comes from `--machine <48k|zxnext>`, `machine` in
`zx.config.json`, or `ZXS_MACHINE` (CLI flags win). `--machine next` is accepted
as an alias for `zxnext`. `.nex` inputs require `zxnext`; `.z80`/`.tap`/`.sna`
remain 48K-only and are refused under `zxnext`.

## What is implemented (M0–M6)

### Z80N CPU and assembler (M0–M1)

All 30 documented Z80N instructions (`SWAPNIB`, `MIRROR`, `TEST`, `BSLA/BSRA/BSRL/BSRF/BRLC`,
`ADD rr,A`, `ADD HL/DE/BC,A`, `PUSH nn` big-endian, `JP (C)`, `LDIX/LDDX/LDIRX/LDDRX/LDPIRX`,
`LDWS`, `NEXTREG`, `PIXELAD/PIXELDN/PIXELDN`, `SETAE`, `MUL D,E`, `MIRROR`, `NEXTREG` via
ports `0x243B/0x253B`, `LD A,MB`, `OUT (C),0` behavior as specified) are available
through `step({ cpu: "z80n" })` and the assembler target `z80n`; `NextMachine`
always runs the Z80N CPU. The opcode reference and conformance fixtures are in
`dna/domain/z80n-opcodes.*` and `dna/conformance/{cpu,assembler}`.

### Machine core, MMU, NextRegs and `.nex` (M2)

- 2 MiB backing RAM; eight MMU slots (8 KiB each) mapped by NextRegs `0x50–0x57`
  with reset pages `FF,FF,10,11,4,5,0,1`; pages `0..223` user RAM, reserved pages
  read as zero, optional 16 KiB ROM at page 255.
- NextReg bus ports `0x243B` (select) / `0x253B` (access); turbo NextReg `0x07`
  multiplier 1/2/4/8 scales the frame clock and CPU clock; no contention model.
- Next reset registers: PC `0x8000`, SP `0xFF00`, IM 1, IFF1/2 clear.
- `.nex` V1.0–V1.2 reader and V1.2 writer (`readNex`/`writeNex`), fixed bank
  order, `nexImageBytes`, and optional palette/Layer2/loading-screen blocks
  skipped on read. Malformed headers fail loudly.
- Toolkit profile plumbing: build, run, verify, test, observe, disasm, trace,
  coverage, keyboard/joystick sessions, MCP tools (`machine` and `nex`
  parameters), preview, state v2 export/import, doctor (`--next-rom` optional),
  and `zxs build --nex`.

### Video basics (M3)

- 9-bit palettes (8 banks × 256 entries, RGB333 + Layer 2 priority bit) with
  NextReg `0x40–0x44` protocol, 8-bit RRRGGGBB expansion, auto-increment,
  two-write 9-bit colour, and `nexload` default palettes.
- Clip windows (`0x18–0x1C`), video reset defaults, and `applyNexLoaderDefaults`.
- Standard ULA + ULANext, bank 5 / shadow bank 7, ULA clip/disable, border
  palette and transparency.
- Layer 2 in 256×192×8bpp, 320×256×8bpp and 640×256×4bpp with toroidal scroll,
  clip, palette offset, transparency, priority bit, and `0x12` bank select.
- Base compositor (priority orders and blend modes), fallback colour `0x4A`,
  border colour.

### Advanced video (M4)

- **Sprites**: 128 sprites, 4/8-bit patterns (16 KiB), scaling 1x–8x,
  rotate-then-mirror, palette offset, transparency `0x4B`, relative composite and
  unified anchors, 512×512 wrap, over-border/clip rules, sprite-0/127 priority,
  collision/max status via port `0x303B`; upload through NextRegs
  `0x34–0x39`/`0x75–0x79` and ports `0x303B`/`0x57`/`0x5B` with lockstep `0x09`
  bit 4.
- **Tilemap**: 40/32 and 80/32 cells, map with attributes or global attribute
  `0x6C`, 256/512 tiles, 4-bit tiles and 1-bit text mode, rotate/mirror, toroidal
  scroll (`0x30`+`0x2F`, `0x31`), clip (`0x1B`), primary/secondary palettes,
  transparency `0x4C`/`0x14`, ULA/tile priority and stencil mode, bank 5 / bank
  7 block-RAM wrap.
- **LoRes/Radastan and Timex**: 128×96×256 and 128×96×4 LoRes with ULA palette,
  scroll `0x32`/`0x33`, clip and transparency; Timex screen 1, hi-colour and
  hi-res (512×192) modes with port `0xFF` shadowing and `0x69` alias.
- **Layer 2 access port `0x123B`**: read/write paging of the bottom 16K/48K,
  shadow bank `0x13`, visibility mirror, and relative bank offset.
- **Copper**: 2 KiB instruction memory via `0x60–0x63`, WAIT/MOVE/NOP/HALT,
  modes 0–3 and frame reset, executed on the raster timeline with WAIT on line
  and dot (`h*8`).
- **Raster interrupt model**: 48K timing shape (312 lines × 448 dots = 69,888
  base T-states), wide area frame lines 32–287, display 64–255, line numbers
  with `0x64` offset latched at display row 0, active line `0x1E`/`0x1F`,
  frame/line interrupt windows (`0x22`/`0x23`), Timex port `0xFF` bit 6
  interrupt latch, and multiple interrupt windows per frame.
- **Raster rendering**: each display scanline snapshots NextRegs, palettes,
  clips, sprite attributes and border; `renderNextFrame` composites each line
  from its snapshot so copper/line-interrupt splits appear in screenshots,
  `screen`, `verify`, MCP `zx_screen` and preview.

### Audio and DMA (M5)

- **AY/TurboSound**: three AY-3-8910/YM2149 PSGs on ports `0xFFFD`/`0xBFFD`/
  `0xBFF5` with chip select and per-chip pan (`0xFFFD` bit 7 + bits 4-2), YM/AY
  volume tables, 12-bit tone generators, 17-bit noise LFSR, 16 envelope shapes
  with R13 restart, active-low mixer `R7`, ABC/ACB stereo (`0x08` bit 5),
  per-chip mono (`0x09` bits 5–7 for PSG0/PSG1/PSG2), TurboSound enable (`0x08`
  bit 1) and hold-reset/mode selection (`0x06` bits 1-0).
- **DACs**: four 8-bit channels A/B (left) and C/D (right), rest `0x80`,
  enable `0x08` bit 3; Soundrive mode 1/2, Profi Covox, Covox, Pentagon/ATM,
  GS Covox and SpecDrum port decode (`0x84` enables), plus NextReg mirrors
  `0x2C`/`0x2D`/`0x2E` (B, A+D, C).
- **Mixer and capture**: 13-bit stereo sum of EAR (512), MIC (128), AY
  (0–2295), DAC (`(A+B)*4` / `(C+D)*4`) and Pi rest (512), silence 1536;
  speaker-only (`0x06` bit 6 + `0x08` bit 4) and issue-2 MIC mute (`0x08`
  bit 0). Deterministic PCM `clamp16((sum - 1536) * 4)`; `run --wav` for
  `zxnext` writes interleaved stereo 16-bit 44.1 kHz audio over the whole run.
- **DMA**: zxnDMA (`0x6B`, exact length) and Zilog mode (`0x0B`, length+1),
  WR0–WR6, LOAD/ENABLE/DISABLE/CONTINUE/RESET, status/read-mask/read-sequence,
  memory or I/O ports A/B, increment/decrement/fixed addressing, continuous and
  burst modes, WR2 prescaler (`32 * P` master cycles per byte), auto restart and
  deterministic timed-burst capture.

### Scaffolding and knowledge pack (M6)

- **Scaffold**: `zxs new my-next --template next` (or `--machine zxnext`)
  writes a Next project (`machine: "zxnext"`, Z80N/NextReg/copper/IM 2 starter,
  Next smoke suite and playbook) that passes `zxs verify` out of the box.
  `zxs init --machine zxnext` onboards an existing Next repo with a Next config,
  smoke suite and playbook. Conflicting 48K/Next template/machine choices fail
  loud.
- **Direct boot IM 2**: there is no NextZXOS ROM ISR, so the Next starter/init
  smoke and recipe install their own IM 2 handler (map RAM page `0x20` at
  `0x0000`, vector at `0x00FF`, `I=0`, `halt` loop). Do not use `IM 1; EI; HALT`
  as a frame loop in direct boot.
- **Knowledge pack**: `zxs setup --agent <codex|claude|omp>` installs generated
  Next reference docs (`next-machine`, `next-video`, `next-advanced-video`,
  `next-audio`, `nex-format`, `z80n-opcodes`), the `next-profile` skill hub and
  the CI-tested `next-copper-split` recipe alongside the 48K pack. Test specs
  can declare `"machine": "zxnext"` to run a Next spec independently of the
  project config.

## State and formats

- `.zxstate` v2 stores the Next profile: registers, NextRegs, sparse non-zero
  8 KiB RAM pages, M3 palettes/clips/aliases, M4 sprite attributes/patterns/
  upload state, 2 KiB copper memory/control state, video-dot timeline, line
  offset, Timex interrupt latch, port `0x123B` configuration/offset, M5 AY chips
  (registers/generators/selected/pans/ticks), DAC channels, beeper bits and DMA
  state, border. Older v2 files without audio/DMA fields restore reset defaults.
- `state export --nex <file>` exports a Next session as `.nex` V1.2; 48K exports
  (`--z80`/`--tap`/`--scr`) are refused on Next.
- `screen --text`/`--attrs` still decode the ULA bitmap/attributes (bank 5/7);
  text rendered only by Layer 2, tilemap or sprites is not OCR'd.

## Known limits (M0–M6)

- No NextZXOS ROM and no `.nex` loading screens.
- Timing uses the 48K shape at all turbo speeds; exact 128K/+3/Pentagon/60 Hz
  timing profiles are not modeled.
- ULA+ (`0x68` bit 3, ports `0xBF3B`/`0xFF3B`) is not implemented yet.
- The sprite per-line time budget is approximated (>100 sprite rows flag);
  collisions are computed during rendering; border-area sprites/tilemap are
  observable through sampling APIs but not in the fixed 256×192 framebuffer.
- Copper timing is base-T/instruction-granular, not 28 MHz sub-dot; mid-line
  changes appear on the next scanline snapshot; RAM/pattern changes are not
  snapshotted per line.
- In 640×256 Layer 2, 80-column tilemap and Timex hi-res, the fixed 256×192
  output samples the left half-width pixel (the right half is available through
  the corresponding `half=1` sampling API).
- Next audio effects apply at CPU-instruction/video-dot boundaries (28 MHz
  master derived from `videoDots`), not sub-instruction cycle exactness; DACs
  have no analog filtering; I2S/Pi register reads (`0x2C`–`0x2E`) are not
  modeled.
- DMA CE/WAIT bus handshaking and contention stalls are not modeled (transfers
  are blocking sync or timed burst); preview player audio remains beeper-only
  for Next, while `run --wav` exposes the full Next mixer.
- Direct boot has no NextZXOS ROM/ISR; Next starter and init smoke programs use
  their own IM 2 handler, and `IM 1` does not vector to a ROM interrupt routine.
- The knowledge-pack `examples/` tutorial remains deferred (reported loud by
  `zxs setup`).
- `gfx` remains a 48K graphic decoder.

See [`dna/domain/next-video.md`](../dna/domain/next-video.md),
[`dna/domain/next-advanced-video.md`](../dna/domain/next-advanced-video.md) and
[`dna/domain/next-audio.md`](../dna/domain/next-audio.md) for the normative
per-feature claims.
