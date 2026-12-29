---
"@zx-vibes/machine": minor
"@zx-vibes/toolkit": minor
---

Add the ZX Spectrum Next M2 machine core and toolkit profile (ADR-0034).

- `@zx-vibes/machine`: `NextMachine`/`createNextMachine` with Z80N execution, a
  2 MiB backing RAM and 8-slot 8 KiB MMU window (NextRegs 0x50-0x57, optional
  16 KiB ROM page 0xFF), NextReg select/access ports 0x243B/0x253B, turbo
  3.5/7/14/28 MHz frame scaling, frame interrupt window, direct-boot reset state;
  plus the `.nex` V1.0-V1.2 reader and V1.2 writer (`readNex`/`writeNex`).
- `@zx-vibes/toolkit`: `machine: "48k" | "zxnext"` project config (alias `next`,
  `ZXS_MACHINE`, `--machine`); Z80N assembly under `zxnext`; `--nex` machine
  source for run/observe/state/preview/MCP; `build --nex` and `state export
  --nex` (48K formats refused on a Next profile); `.zxstate` v2 envelope for
  Next sessions (profile, registers, NextRegs/MMU, sparse non-zero 8 KiB RAM
  pages) while still reading v1; profile-aware hang heuristics, preview player
  and doctor (Next direct boot needs no ROM). No NextZXOS ROM is bundled.
