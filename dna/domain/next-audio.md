# ZX Spectrum Next Audio and DMA (M5 slice)

Status: M5 slice. Normative reference for the Next AY/TurboSound PSGs, the four
8-bit DAC channels and card port decode, the EAR/MIC/AY/DAC/Pi mixer,
zxnDMA/Zilog DMA and deterministic stereo audio capture implemented by
`@zx-vibes/machine` (ADR-0037). The Next machine core is in `next-machine.md`;
video is in `next-video.md` and `next-advanced-video.md`.

## AY/TurboSound

<!-- provenance: next-spec -->
- [id: NEXT-AUDIO-AY-001] Three AY-3-8910/YM2149-compatible PSGs share ports
  `0xFFFD` (write selects register address or TurboSound chip/pan; read returns
  the selected register), `0xBFFD` (write selected register) and `0xBFF5` (read
  chip id in bits 7-6 and register address in bits 4-0; ids PSG0=3, PSG1=2,
  PSG2=1). The PSG clock is 28 MHz / 16 = 1.75 MHz and the chip tick is 28 MHz /
  128 = 218,750 Hz. NextReg `0x06` bits 1-0 select YM2149/ZXN (`00`/`10`),
  AY-3-8910 (`01`) or hold reset (`11`); entering or leaving hold reset (and
  reset) clears all chip registers with R7=`0xFF` (all tone/noise disabled,
  active-low). Ports are enabled by NextReg `0x84` bit 0. In AY mode reads mask
  R1/R3/R5 to 4 bits, R6 to 5 bits, R8-R10 to 5 bits and R13 to 4 bits, and
  register addresses 16-31 alias the low nibble; YM mode returns the full
  written byte and addresses 16-31 read `0xFF`.

<!-- provenance: next-spec -->
- [id: NEXT-AUDIO-AY-002] Each chip has three 12-bit tone generators (R0/R1,
  R2/R3, R4/R5; period 0 behaves as 1), one 17-bit noise LFSR (feedback old bit0
  XOR old bit3, output new bit0, seed 1, R6 period 0/1 = 1, clocked at half the
  tone tick rate) and a shared 32-level envelope generator with 16 R13 shapes
  (continue/attack/alternate/hold), R11/R12 16-bit period (0 behaves as 1) and
  restart of the envelope on writing R13. R7 bits 0-2 disable tone A-C and bits
  3-5 disable noise A-C (active-low); a channel sounds when `(tone | toneDisable)
  AND (noise | noiseDisable)`. Fixed volumes use the 16-entry AY table in AY
  mode or the 32-entry logarithmic YM table (`2v+1` for volume v) in YM mode;
  R8-R10 bit 4 selects the envelope level (5-bit YM / high 4 bits AY).

<!-- provenance: next-spec -->
- [id: NEXT-AUDIO-AY-MIX-001] NextReg `0x08` bit 1 enables TurboSound; when
  enabled, writing `0xFFFD` with bit 7=1 and bits 4-2=`111` selects a chip
  (bits 1-0: `11`=PSG0, `10`=PSG1, `01`=PSG2; `00` is treated as PSG0 following
  Klive) and sets that chip's pan (bit 6 left, bit 5 right). When TurboSound is
  disabled, selection and pan are frozen and only the selected chip is audible.
  Per chip, ABC stereo is left=A+B / right=B+C; `0x08` bit 5 selects ACB
  (left=A+C / right=B+C). NextReg `0x09` bits 5, 6 and 7 select mono output for
  PSG0, PSG1 and PSG2 respectively (left=right=A+B+C). Per-chip pan then gates
  the two sides; AY sums are 0..765 per side per chip (up to 2295 with three
  chips in mono).

## DACs and mixer

<!-- provenance: next-spec -->
- [id: NEXT-AUDIO-DAC-001] Four 8-bit DAC channels A/B (left) and C/D (right)
  reset to `0x80` and are enabled by NextReg `0x08` bit 3; disabling them resets
  all four channels to `0x80`. Card port decode uses low-byte matching and
  NextReg `0x84` enables: Soundrive mode 1 (`0x1F`=A, `0x0F`=B, `0x4F`=C,
  `0x5F`=D; bit 1), Soundrive mode 2 (`0xF1`=A, `0xF3`=B, `0xF9`=C, `0xFB`=D;
  bit 2), Profi Covox (`0x3F`=A, `0x5F`=D; bit 3), Covox (`0x0F`=B, `0x4F`=C;
  bit 4), Pentagon/ATM (`0xFB`=A+D only when Soundrive mode 2 is disabled; bit
  5), GS Covox (`0xB3`=B+C; bit 6) and SpecDrum (`0xDF`=A+D; bit 7). NextReg
  mirrors `0x2C`=B, `0x2D`=A+D and `0x2E`=C write channels without the `0x84`
  card enables but still require `0x08` bit 3; reads of `0x2C`-`0x2E` are the
  I2S/Pi peripheral and are not DAC reads.

<!-- provenance: next-spec -->
- [id: NEXT-AUDIO-MIX-001] The stereo mixer sums each side with 13-bit range:
  EAR (port `0xFE` bit 4 -> 512), MIC (`0xFE` bit 3 -> 128), AY (0..2295), DAC
  (`(A+B)*4` left, `(C+D)*4` right; 0..2040) and the Pi rest (512), giving a
  silent sum of 1536 (AY/DAC silent plus Pi baseline). NextReg `0x06` bit 6
  with `0x08` bit 4 (speaker-only) mutes EAR and MIC from the internal speaker
  mix; `0x08` bit 0 (issue 2) mutes MIC in the mix. Port `0xFE` writes still
  drive border bits and beeper bits.

<!-- provenance: next-spec -->
- [id: NEXT-AUDIO-DMA-001] DMA is exposed at low-byte port `0x6B` (zxnDMA, block
  length exact) and `0x0B` (Zilog mode, block length+1, wrapping up to 65536
  bytes), gated by NextReg `0x82` bit 5 and `0x85` bit 1 respectively. It
  implements WR0-WR6, LOAD (`0xCF`), ENABLE (`0x87`/WR3 bit 6), DISABLE
  (`0x83`), CONTINUE (`0xD3`), RESET (`0xC3`), REINITIALIZE STATUS (`0x8B`),
  READ STATUS (`0xBF`), INITIALIZE READ SEQUENCE (`0xA7`) and READ MASK FOLLOWS
  (`0xBB`) with the status byte `00E1101T` (bits 7-6=0, bit5 E, bit4=1, bit3=1,
  bit2=0, bit1=1, bit0 T). Read sequences order status, counter low/high, port A
  low/high, port B low/high by the read mask (default `0x7F`). Port A/B may be
  memory or I/O with increment/decrement/fixed address modes; direction bit is
  WR0 bit 2; modes are WR4 continuous (0/1) or burst (2); WR5 bit 5 enables
  auto restart; WR2 timing byte bit 5 requests a prescaler byte, giving one
  byte every `32 * prescaler` 28 MHz master cycles.

## Deterministic capture and state

<!-- provenance: decision:ADR-0037 -->
- [id: NEXT-AUDIO-PCM-001] Next stereo PCM maps mixer sums by
  `clamp16((sum - 1536) * 4)`. `run --wav` for the Next profile writes
  interleaved stereo 16-bit PCM at 44.1 kHz over a global 28 MHz master-clock
  grid spanning the whole run
  (`samples = floor((endMaster - startMaster) * rate / 28_000_000)`), replaying
  captured events (AY address/data, DAC ports/NextReg mirrors, audio control
  writes, port-FE beeper bits) in timestamp order from a snapshot taken at
  capture start. Synchronous DMA blocks run at instruction granularity; timed
  bursts stamp each byte at its scheduled master time and advance from the
  video timeline so captured DAC output is deterministic and ordered. 48K WAV
  output remains the existing mono beeper stream.

<!-- provenance: decision:ADR-0037 -->
- [id: NEXT-AUDIO-STATE-001] `.zxstate` v2 optionally stores M5 audio state
  (per-chip registers, tone/noise/envelope counters and LFSR, selected chip,
  pans, AY tick clock, DAC channels, beeper bits) and DMA state (programmed
  starts/lengths/modes, current addresses, transferred count, status flags,
  read sequence/mask and burst schedule). Files without these fields restore
  reset defaults, keeping M2-M4 snapshots readable. Next remains an opt-in
  profile and 48K behavior is unchanged.

## Limits

<!-- provenance: decision:ADR-0037 -->
- [id: NEXT-AUDIO-LIMIT-001] Audio effects are applied at CPU-instruction /
  video-dot boundaries using the 28 MHz master derived from `videoDots` (no
  sub-instruction cycle modeling); DAC output has no analog filtering; I2S/Pi
  register reads (`0x2C`-`0x2E`) are not modeled; DMA CE/WAIT bus handshaking
  and contention stalls are not modeled (blocking synchronous or timed burst
  only); preview player audio remains the 48K beeper model for Next while
  `run --wav` exposes the full mixer output; no NextZXOS ROM is bundled.
