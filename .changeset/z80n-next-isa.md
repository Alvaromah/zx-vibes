---
"@zx-vibes/asm": minor
"@zx-vibes/cpu": minor
---

Add ZX Spectrum Next Z80N support as an opt-in instruction-set profile (ADR-0033).

- `@zx-vibes/asm`: `assemble`/`assembleFile` accept `target: "z80n"`, and
  `zxasm assemble|disasm` accept `--target z80n`. All 30 Z80N instructions are
  encoded from the generated table projected from `dna/domain/z80n-opcodes.yaml`
  and disassembled under the same target. The default `z80` target is unchanged
  and still rejects Z80N mnemonics.
- `@zx-vibes/cpu`: `step()` accepts `cpu: "z80n"` to execute the Z80N extended
  ED-page instructions (SWAPNIB, MIRROR A, TEST n, barrel shifts, MUL D,E,
  ADD rr,A/nn, PUSH nn, OUTINB, NEXTREG, PIXELDN/PIXELAD, SETAE, JP (C),
  LDIX/LDDX/LDIRX/LDDRX/LDPIRX, LDWS). The default `z80` profile keeps classic
  ED-page NONI behaviour and the 48K/FUSE results unchanged.
- New `next-spec` provenance with Z80N domain docs, opcode validator, conformance
  fixtures and a Z80N round-trip phase.
