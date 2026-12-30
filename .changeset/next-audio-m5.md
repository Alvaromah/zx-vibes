---
"@zx-vibes/machine": minor
"@zx-vibes/toolkit": minor
---

Add the ZX Spectrum Next M5 audio and DMA slice and wire it into the toolkit (ADR-0037).

- `@zx-vibes/machine`: three AY-3-8910/YM2149-compatible PSGs with TurboSound
  selection/pan, YM/AY volume tables, tone/noise/envelope generators, ABC/ACB
  stereo, per-chip mono and hold-reset; four 8-bit DAC channels with Soundrive
  1/2, Profi Covox, Covox, Pentagon/ATM, GS Covox and SpecDrum port decode plus
  NextReg 0x2C-0x2E mirrors; 13-bit EAR/MIC/AY/DAC/Pi mixer with speaker-only
  and issue-2 controls; zxnDMA/Zilog DMA (ports 0x6B/0x0B, WR0-WR6,
  LOAD/ENABLE/CONTINUE/RESET, status/read mask, memory/IO ports, burst prescaler
  and auto restart); deterministic event-replay capture and stereo PCM.
- `@zx-vibes/toolkit`: `run --wav` writes stereo 16-bit 44.1 kHz WAV for Next
  runs from the full mixer, `.zxstate` v2 persists M5 audio/DMA state
  (backward compatible with M2-M4 files), and the Next profile docs/conformance
  cover the M5 slice. Preview player audio remains beeper-only for Next.
