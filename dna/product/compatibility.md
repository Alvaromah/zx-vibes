# Compatibility & Public Surface

The frozen npm/runtime surface of zx-vibes: published package names, bins,
runtime requirements, and the hard compatibility constraints. Contract-tier —
these are the names consumers depend on.

## Runtime

- [id: COMPAT-RUNTIME-001] All published packages are ESM (`"type": "module"`) and require Node.js >= 20. [provenance: contract]

## Published packages & bins

- [id: COMPAT-PKG-EMU-001] The emulator ships as a library family: `@zx-vibes/cpu` (Z80/Z80N core), `@zx-vibes/ula` (ULA timing), and `@zx-vibes/machine` (the integrated 48K face plus the M2 ZX Spectrum Next `NextMachine`, MMU/NextReg helpers and `.nex` codec); `machine` is the integrated entry consuming `cpu` + `ula`. No bin. [provenance: decision:ADR-0034]
- [id: COMPAT-PKG-ASM-001] `@zx-vibes/asm` is the assembler/disassembler; it exposes `zxasm` as the canonical bin and `spectral-asm` as a compatibility alias (both the same entry). [provenance: contract]
- [id: COMPAT-PKG-TOOLKIT-001] `@zx-vibes/toolkit` is the orchestration toolkit; it exposes the bins `zxs`, `zxs-mcp`, and `zx-vibes`. [provenance: contract]
- [id: COMPAT-PKG-CREATE-001] `create-zx-vibes` is the scaffolder; it exposes the `create-zx-vibes` bin (used as `npm create zx-vibes`). [provenance: contract]
- [id: COMPAT-PKG-UMBRELLA-001] `zx-vibes` is the umbrella package aggregating the toolkit bins: `zx-vibes`, `zxs`, `zxs-mcp`, and `zxasm` (the assembler bin delegates to `@zx-vibes/asm`). [provenance: contract]
- [id: COMPAT-PKG-LEGACY-001] `@zx-vibes/emulator` is the **legacy** monolithic emulator package, superseded by the `cpu`/`ula`/`machine` family and scheduled for deletion at the Phase-5 cutover; it is not part of the frozen forward surface. [provenance: decision:ADR-0014]

## Version surface

- [id: COMPAT-VER-001] The public version surface is kept consistent across the umbrella and its bins/packages by the `check:versions` gate (`scripts/check-version-consistency.js`); individual library versions may differ but the advertised `zx-vibes` surface is unified. [provenance: contract]

## Hard constraints

- [id: COMPAT-Z80-001] `.z80` snapshot support (and `.tap`/`.sna` load) targets the **48K** profile only: `.z80` v1/v2/v3 are read/written under the 48K page constraint (`snapshot-z80.md`); 128K-only snapshots are out of scope. The additive `zxnext` profile (ADR-0033/ADR-0034) uses `.nex` V1.0–V1.2 for programs and refuses `.z80` export/load; the default profile remains `48k`. [provenance: decision:ADR-0034]
- [id: COMPAT-ASM-001] The embedded `spectral` assembler is the default and needs no external tool; `sjasmplus` is an **optional** external backend, required only for projects that intentionally use syntax outside the embedded assembler. [provenance: contract]
- [id: COMPAT-ROM-001] The 48K ROM is shipped as licensed binary data (16384 bytes), not specified byte-for-byte by the DNA; `doctor` checks its presence and size. No NextZXOS ROM is shipped (copyright-restricted): the `zxnext` profile direct-boots programs, and an optional caller-supplied 16 KiB Next ROM is only checked by `doctor` when `--next-rom` is given. [provenance: decision:ADR-0034]

- [id: COMPAT-NEXT-VIDEO-001] The `zxnext` profile renders the M3+M4 Next video subset: 9-bit palettes, clip windows, standard ULA + ULANext, LoRes/Radastan, Timex screen 1 / hi-colour / hi-res, Layer 2 256×192×8 / 320×256×8 / 640×256×4 with port-0x123B paging, 128 hardware sprites (4/8-bit patterns, scaling, rotate/mirror, relative composite/unified, over-border/clip, collision status), the hardware tilemap (40/80 columns, attrs/text/512 tiles, scroll/clip/palette/priority), the combined ULA/tilemap + Layer 2 + sprite compositor (six orders, stencil, blending, priority colour, fallback, border palette), copper (0x60-0x63 upload and modes) and frame/line raster interrupts (0x1E/0x1F/0x22/0x23/0x64) with per-scanline raster snapshots for rendering. ULA+, the exact sprite per-line time budget and 28 MHz sub-dot copper timing remain deferred (see `dna/domain/next-video.md` and `dna/domain/next-advanced-video.md`). The 48K profile rendering is unchanged. [provenance: decision:ADR-0036]

- [id: COMPAT-NEXT-AUDIO-001] The `zxnext` profile implements the M5 audio/DMA subset: three AY/YM-compatible PSGs with TurboSound selection/pan, ABC/ACB stereo, per-chip mono, YM/AY volume tables, noise LFSR and envelopes; four 8-bit DAC channels across Soundrive 1/2, Profi Covox, Covox, Pentagon/ATM, GS Covox and SpecDrum port decode plus NextReg mirrors; the 13-bit EAR/MIC/AY/DAC/Pi mixer with deterministic `(sum-1536)*4` PCM; and zxnDMA/Zilog DMA (memory/IO transfers, prescaler bursts, auto restart, read sequences/status). Audio effects align to CPU-instruction/video-dot boundaries, DMA CE/WAIT stalls and I2S/Pi reads are omitted, and preview audio remains beeper-only for Next. [provenance: decision:ADR-0037]

- [id: COMPAT-NEXT-M6-001] `zxs new --template next` / `--machine zxnext` and `zxs init --machine zxnext` emit Next projects (config `machine: "zxnext"`, Z80N starter, Next smoke suite and playbook) that verify green; the installed knowledge pack carries generated Next reference docs, the `next-profile` skill and the CI-tested `next-copper-split` recipe. Test specs accept a per-spec `machine` override. 48K default scaffolding and knowledge remain unchanged. [provenance: decision:ADR-0038]

## Degrees of freedom

- [id: COMPAT-FREE-001] Exact published version numbers, changeset cadence, and internal (non-`@zx-vibes`-public) module paths are Incidental; only the package names, bins, runtime floor, and the constraints above are frozen. [provenance: decision:ADR-0001]

## Provenance

- Package/bin names and the runtime floor are `contract` (grounded in the
  workspace `package.json` surface); the emulator lib-family and legacy-package
  status are `decision:ADR-0014`. No `UNKNOWN`. Cross-references: `overview.md`
  (products), `cli.md` / `assembler.md` (the bins' surfaces), `snapshot-z80.md`
  (the 48K `.z80` constraint).
