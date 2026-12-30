# __NAME__ — ZX Spectrum Next (zx-vibes)

You are developing a Z80/Z80N assembly program for the ZX Spectrum Next with a
real feedback loop. One rule governs everything:

> **Never report success without running and looking.**

This project targets the opt-in `zxnext` machine profile (`zx.config.json`
`"machine": "zxnext"`), so the toolkit assembles with the Z80N target and
renders the Next compositor (palettes, ULA/ULANext, Layer 2, sprites, tilemap,
LoRes/Timex, copper and raster splits). The 48K profile is unchanged.

## The loop (non-negotiable)

After EVERY source change:

```bash
zxs build --json                # Z80N assembly, JSON diagnostics
zxs build --nex --json          # optional: .nex V1.2 image
zxs verify --json               # build -> run -> tests acceptance gate
zxs run --frames 120 --json     # run under the hang watchdog
zxs run --frames 120 --wav next.wav --json   # stereo Next audio capture
zxs run --screenshot next.png --scale 3 --border --json
```

Read the JSON: `status` must be `"ok"`, `haltSynced` must be `true`, and
`frameBudget.overrunFrames` must be `0`. A program that assembles is not a
program that works — LOOK at the screenshot/PNG and assert observable state.
Exit codes: 0 ok · 1 error · 2 hang · 3 environment.

Next hardware truth lives in the installed knowledge pack (`reference/next-*.md`,
`reference/nex-format.md`, `reference/z80n-opcodes.md`) and the Next skill.
Install the full pack (skills, reference, tested recipes) with
`zxs setup --agent <codex|claude|omp>`.

Known limits of this profile: 48K frame timing shape at all turbo speeds, ULA+
not modeled, audio effects align to instruction/video-dot boundaries, DMA
CE/WAIT stalls omitted, preview audio beeper-only, and no NextZXOS ROM is
bundled (direct boot only). `zxs verify` exits `0` only when build, run and
every spec under `tests/` pass; any non-zero exit means "not done yet".
