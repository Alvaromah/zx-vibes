# ZX Spectrum Next Machine (M2 core)

Status: M2 slice. Normative reference for the Next machine profile implemented by
`@zx-vibes/machine` as `NextMachine` (`createNextMachine`) and selected by the
toolkit's `machine: "zxnext"`. M2 covers the CPU profile, 2 MiB RAM/MMU, NextReg
bus, turbo/frame timing, interrupt skeleton and `.nex` loading; video layers,
audio, DMA, copper and raster-accurate interrupts are later slices.

## CPU profile and direct boot

<!-- provenance: next-spec -->
- [id: NEXT-MACHINE-CPU-001] The Next runs the Z80N instruction set: every
  `NextMachine.stepInstruction()` call drives `@zx-vibes/cpu` `step()` with
  `cpu: "z80n"` (Z80N is always enabled on the Next, not opt-in).

<!-- provenance: next-spec -->
- [id: NEXT-MACHINE-BOOT-001] No NextZXOS ROM is bundled (ADR-0033/ADR-0034).
  Direct-boot reset registers are the Z80 reset values with IM 1 (the Next
  documentation: "the default for Next is 1"), `IFF1=IFF2=0`, `PC=0x8000` and
  `SP=0xFF00`, so a raw binary loaded at the default origin starts on a valid
  stack. The optional 16 KiB ROM image is zero unless the caller supplies one.

<!-- provenance: next-spec -->
- [id: NEXT-MACHINE-HALT-001] HALT detection matches the 48K machine: `PC` stays
  on the `0x76` opcode (or the byte after a redundant `DD`/`FD` prefix), and
  interrupts leave HALT by pushing the instruction after it.

## Memory and MMU

<!-- provenance: next-spec -->
- [id: NEXT-MACHINE-RAM-001] Backing RAM is 2 MiB (256 × 8 KiB pages). Pages
  `0x00..0xDF` (0..223) are the 1792 KiB user RAM addressed by the MMU (16 KiB
  bank `n` = pages `2n` and `2n+1`, banks 0..111). Pages `0xE0..0xFE` are
  reserved: read 0, writes ignored. Page `0xFF` is the ROM page.

<!-- provenance: next-spec -->
- [id: NEXT-MACHINE-MMU-001] The Z80's 64 KiB address space is eight 8 KiB slots
  (`address >> 13`); slot `s` maps the page stored in NextReg `0x50 + s`. The
  reset mapping is `[0xFF, 0xFF, 10, 11, 4, 5, 0, 1]` (ROM at `0x0000-0x3FFF`;
  16K bank 5 at `0x4000`; bank 2 at `0x8000`; bank 0 at `0xC000`).

<!-- provenance: next-spec -->
- [id: NEXT-MACHINE-ROM-001] Page `0xFF` in slots 0 and 1 reads the low and high
  8 KiB halves of the 16 KiB ROM image respectively and ignores writes. Page
  `0xFF` in any other slot, and reserved pages `0xE0..0xFE`, read 0 and ignore
  writes.

<!-- provenance: next-spec -->
- [id: NEXT-MACHINE-WINDOW-001] `machine.memory` is a flat 64 KiB
  `Uint8Array`-like view over the live MMU: numeric reads/writes map through the
  current slots, so writes land in the 2 MiB backing store and two slots mapped
  to the same page stay coherent. `slice`/`subarray` return window copies and
  `set` writes through the window. `ram` is the 2 MiB backing array;
  `readPage`/`writePage`/`loadBank`/`bankBytes` address pages/banks directly.

## NextReg bus

<!-- provenance: next-spec -->
- [id: NEXT-MACHINE-NEXTREG-PORTS-001] NextRegs are selected/written/read on
  port pair `0x243B` (select) and `0x253B` (access): writing `0x243B` selects a
  register, reading it returns the selection; `0x253B` reads/writes the selected
  register. The Z80N `NEXTREG` instructions drive this same pair on `io`.

<!-- provenance: next-spec -->
- [id: NEXT-MACHINE-NEXTREG-TURBO-001] NextReg `0x07` bits 1:0 select CPU speed:
  `0` = 3.5 MHz, `1` = 7 MHz, `2` = 14 MHz, `3` = 28 MHz (multipliers 1/2/4/8);
  reserved bits 7:2 are stored as 0.

<!-- provenance: next-spec -->
- [id: NEXT-MACHINE-NEXTREG-MMU-001] NextRegs `0x50..0x57` are the MMU slot
  pages; writes take effect immediately on the next memory access.

<!-- provenance: next-spec -->
- [id: NEXT-MACHINE-NEXTREG-M2-001] From M3 the video NextRegs (0x12-0x1C,
  0x40-0x44, 0x4A-0x4C, 0x68-0x71) have hardware side effects per
  `next-video.md` and `next-advanced-video.md`, and the remaining audio/DMA
  registers stay raw R/W storage (reset 0) until their slices land; M4 adds
  sprites (0x34-0x39, 0x75-0x79, ports 0x303B/0x57/0x5B), tilemap
  (0x2F/0x30/0x31, 0x6A-0x6F), copper (0x60-0x63), raster/interrupt
  (0x1E/0x1F/0x22/0x23/0x64) and Layer 2 paging (port 0x123B).

## Timing and interrupts

<!-- provenance: next-spec -->
- [id: NEXT-MACHINE-FRAME-001] The base (3.5 MHz) video frame is 69888 T-states
  (312 lines × 224 T). The CPU frame length is `69888 × speedMultiplier` CPU
  T-states (`frameTStates`), and the effective CPU clock (`cpuClockHz`) is
  `3,500,000 × speedMultiplier` Hz.

<!-- provenance: next-spec -->
- [id: NEXT-MACHINE-INT-001] The frame INT window starts at the frame boundary
  and lasts 32 base T-states scaled by the speed multiplier (0x22 bit 2
  disables it); M4 adds line interrupt windows and 0x22 bit 7 signal readback
  per `NEXT-ADV-INT-001`. Maskable interrupt acceptance is the shared Z80
  sequence (`acceptInterrupt`: IM 0/1 vector `0x0038` in 13 T, IM 2 vector
  19 T; pushes return address, clears IFF1/2, bumps R). Direct-boot registers
  start with IFF1=0, so interrupts fire only after the program enables them.

## Resolutions (ADR-0034)

<!-- provenance: decision:ADR-0034 -->
- [id: NEXT-MACHINE-CONTENTION-001] M2 models no ULA memory contention for the
  Next profile (the `.nex` loader disables contention by setting NextReg 0x08
  bit 6; native Next RAM is uncontended). Re-enabling 48K/128K contention modes
  is deferred to a later slice.

<!-- provenance: decision:ADR-0036 -->
- [id: NEXT-MACHINE-INT-WINDOW-001] M2 aligned the frame interrupt window with
  the shared 48K frame model (32 base T at frame start, scaled by turbo); M4
  adds raster line interrupts, active line registers and the 0x64 line offset
  per `NEXT-ADV-RASTER-001`/`NEXT-ADV-INT-001` while keeping the 48K timing
  shape. Exact Next multi-timing profiles (48K/128K/+3/Pentagon/60 Hz) remain
  deferred.

<!-- provenance: decision:ADR-0034 -->
- [id: NEXT-MACHINE-TURBO-CLOCK-001] Writing NextReg 0x07 with a different
  speed rescales the frame-relative clock by `newMultiplier / oldMultiplier`
  (floored, clamped below the new frame length) so the machine keeps its point
  in the video frame; a speed change affects the current frame's remaining
  budget accordingly.

<!-- provenance: decision:ADR-0034 -->
- [id: NEXT-MACHINE-RESET-001] `reset()` returns the direct-boot state: zero
  2 MiB RAM, reset NextRegs/MMU defaults, `NEXT_RESET_REGISTERS` (PC 0x8000,
  SP 0xFF00, IM 1), clock/totals/frames zero, not halted. `frames` counts
  completed `runFrame` calls; `tStatesTotal` counts CPU T-states executed.
