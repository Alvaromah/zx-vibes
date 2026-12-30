# ZX Spectrum Next — opt-in profile from scaffold to audio

Reach for this skill whenever the task targets the **ZX Spectrum Next**
(`--machine zxnext`, alias `next`). The default 48K profile is unchanged; Next
is additive and every Next rule below is backed by the generated reference:
[`next-machine.md`](../reference/next-machine.md),
[`next-video.md`](../reference/next-video.md),
[`next-advanced-video.md`](../reference/next-advanced-video.md),
[`next-audio.md`](../reference/next-audio.md),
[`nex-format.md`](../reference/nex-format.md) and
[`z80n-opcodes.md`](../reference/z80n-opcodes.md).

## Start a Next project

```bash
zxs new my-next --template next     # or: zxs new my-next --machine zxnext
cd my-next
zxs verify --json                   # build + run + smoke, green out of the box
zxs build --nex --json              # optional .nex V1.2 image
zxs preview --watch
```

Existing Next source? `zxs init --machine zxnext` writes a `zx.config.json`
with `"machine": "zxnext"`, a Next smoke suite, and the Next playbook.
`zx.config.json` `machine` (or `--machine zxnext` / `ZXS_MACHINE=zxnext`) makes
the assembler target Z80N and selects the Next compositor.

## Direct boot two rules that bite

1. **There is no NextZXOS ROM ISR.** `im 1; ei; halt` jumps to `0x0038`, which
   is unpopulated RAM in direct boot. Install your own **IM 2** handler: map a
   RAM page at `0x0000` (`nextreg 0x50, 0x20`), write the handler address at
   `0x00FF` (I=0, data bus `0xFF`), then `im 2; ei`. See the CI-tested recipe
   [`next-copper-split`](../recipes/next-copper-split/README.md) and the
   `next` starter. This gives a real `haltSynced` / `frameBudget` loop.
2. **Ports and NextRegs are not the 48K map.** Use the NextReg bus
   (`NEXTREG n,a/m` or ports `0x243B`/`0x253B`) for turbo `0x07`, MMU `0x50`-
   `0x57`, video, copper and audio control. `.z80`/`.tap`/`.sna` are refused
   under `zxnext`; use `.nex` or a session `.zxstate` v2.

## Test and observe

- `zxs test` specs can set `"machine": "zxnext"` per spec; otherwise the
  project config selects it. Assert with the shared DSL (`memEquals`,
  `screenChanged`, `borderColor`, `frameBudget`, `at`, ...).
- Next screenshots render the Next compositor at 256×192; `pixelAt`/OCR still
  read the ULA bitmap/attributes, so assert Next-only layers through
  `screenChanged`/`screenDiff` or inspect the PNG.
- Audio: `zxs run --wav next.wav --json` captures the full Next mixer (AY/
  TurboSound, DACs, EAR/MIC, Pi baseline) as stereo 16-bit 44.1 kHz WAV; 48K
  WAV stays mono beeper. Preview audio remains beeper-only for Next.

## Where the pieces live

- [next-machine.md](../reference/next-machine.md) — MMU, NextReg bus, turbo,
  interrupts, direct boot.
- [next-video.md](../reference/next-video.md) and
  [next-advanced-video.md](../reference/next-advanced-video.md) — palettes,
  ULA/ULANext, Layer 2, sprites, tilemap, copper, raster splits, LoRes/Timex.
- [next-audio.md](../reference/next-audio.md) — AY/TurboSound, DACs, mixer,
  zxnDMA/Zilog DMA and capture.
- [nex-format.md](../reference/nex-format.md) — `.nex` image layout.
- [z80n-opcodes.md](../reference/z80n-opcodes.md) — 30 Z80N instructions.

Known limits to state honestly: 48K timing shape at all turbo speeds, ULA+
deferred, instruction/video-dot-granular audio and copper (not 28 MHz sub-dot),
DMA CE/WAIT stalls omitted, I2S/Pi reads not modeled, preview audio beeper-only,
and no NextZXOS ROM.
