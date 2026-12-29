# Z80N (ZX Spectrum Next) Extended Instructions

Status: first slice (all 30 Next-specific instructions in the SpecNext Wiki table).
This file and `z80n-opcodes.yaml` are the normative domain reference for the Z80N
instruction encodings, flags and timing the assembler (`target: "z80n"`), the
disassembler (`target: "z80n"`) and `@zx-vibes/cpu` (`step({ cpu: "z80n" })`)
implement.

Z80N instructions are an **opt-in profile** (`.harness/decisions.md` ADR-0033):
the default `z80` target and the 48K machine keep the classic Z80 behaviour,
including ED-page NONI timing at the slots Z80N reuses.

## Machine-Readable Table

`z80n-opcodes.yaml` is the canonical tabular form, parsed as YAML by
`conformance/domain/z80n-opcodes-check.mjs` through the same `normalizeTable`
loader as `z80-opcodes.yaml`, and projected by `scripts/gen-opcode-table.mjs`
into `packages/asm/src/generated/z80n-opcodes-table.ts` (drift-gated).

Reserved slot tokens (lowercase, case-sensitive):

- `n` — 8-bit immediate (also the NextReg number in `NEXTREG`).
- `m` — second 8-bit immediate (value of `NEXTREG n,m`).
- `nn` — 16-bit immediate emitted as the byte pair `nn-low`, `nn-high`, except
  `PUSH nn` whose encoding carries `nn-high` then `nn-low`.

## Instruction Set

<!-- provenance: next-spec -->
- [id: Z80N-OPC-SWAPNIB-001] `SWAPNIB` (`ED 23`, 8 T) exchanges the high and low
  nibbles of `A`. No flags change.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-MIRROR-A-001] `MIRROR A` (`ED 24`, 8 T) reverses the order of
  bits 0..7 of `A`. No flags change. The assembler also accepts the short form
  `MIRROR`.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-TEST-N-001] `TEST n` (`ED 27 n`, 11 T) computes `A AND n` and
  writes the full AND flag set (`S`, `Z`, undocumented 5/3 from the result,
  `H=1`, `PV=parity`, `N=0`, `C=0`) without modifying `A`.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-BSLA-DE-B-001] `BSLA DE,B` (`ED 28`, 8 T) shifts `DE` left by
  `B & 31` bits; a shift of 16 or more yields 0. No flags change.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-BSRA-DE-B-001] `BSRA DE,B` (`ED 29`, 8 T) shifts `DE` right
  arithmetically by `B & 31` bits (sign-extending bit 15). No flags change.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-BSRL-DE-B-001] `BSRL DE,B` (`ED 2A`, 8 T) shifts `DE` right
  logically by `B & 31` bits. No flags change.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-BSRF-DE-B-001] `BSRF DE,B` (`ED 2B`, 8 T) shifts `DE` right by
  `B & 31` bits, filling the vacated high bits with ones. No flags change.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-BRLC-DE-B-001] `BRLC DE,B` (`ED 2C`, 8 T) rotates the 16-bit
  `DE` left circularly by `B & 15` bits. No flags change.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-MUL-D-E-001] `MUL D,E` (`ED 30`, 8 T) computes the unsigned
  16-bit product `DE = D * E`. No flags change. The assembler also accepts the
  short form `MUL`.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-ADD-HL-A-001] `ADD HL,A` (`ED 31`, 8 T) adds zero-extended `A`
  to `HL`. The T80N core updates **only** `C` (cleared); `S`, `Z`, 5/3, `H`,
  `PV` and `N` are preserved.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-ADD-DE-A-001] `ADD DE,A` (`ED 32`, 8 T) is `ADD HL,A` on `DE`
  (carry cleared, other flags preserved).

<!-- provenance: next-spec -->
- [id: Z80N-OPC-ADD-BC-A-001] `ADD BC,A` (`ED 33`, 8 T) is `ADD HL,A` on `BC`
  (carry cleared, other flags preserved).

<!-- provenance: next-spec -->
- [id: Z80N-OPC-ADD-HL-NN-001] `ADD HL,nn` (`ED 34 nn-low nn-high`, 16 T) adds
  the 16-bit immediate to `HL`; no flags change; `WZ` receives `nn`.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-ADD-DE-NN-001] `ADD DE,nn` (`ED 35 nn-low nn-high`, 16 T) adds
  the 16-bit immediate to `DE`; no flags change; `WZ` receives `nn`.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-ADD-BC-NN-001] `ADD BC,nn` (`ED 36 nn-low nn-high`, 16 T) adds
  the 16-bit immediate to `BC`; no flags change; `WZ` receives `nn`.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-PUSH-NN-001] `PUSH nn` (`ED 8A high low`, 23 T) decrements `SP`
  by 2 and writes `nn` big-endian (the encoding itself carries the high byte
  first). No flags change; the low byte of the immediate is left in `WZ` low.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-OUTINB-001] `OUTINB` (`ED 90`, 16 T) outputs `(HL)` to port
  `BC` then increments `HL`; `B` is unchanged (unlike `OUTI`) and no flags
  change.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-NEXTREG-N-M-001] `NEXTREG n,m` (`ED 91 n m`, 20 T) writes
  immediate `m` to Next register `n`. No flags change.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-NEXTREG-N-A-001] `NEXTREG n,A` (`ED 92 n`, 17 T) writes `A` to
  Next register `n`. No flags change.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-NEXTREG-A-N-001] `NEXTREG A,n` (`ED C7 n`, 12 T) reads Next
  register `n` into `A` (core 3.03+). No flags change.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-PIXELDN-001] `PIXELDN` (`ED 93`, 8 T) advances `HL` from a ULA
  bitmap byte address to the same pixel column one line down, wrapping within
  the 0x4000/0x4800/0x5000 thirds. No flags change.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-PIXELAD-001] `PIXELAD` (`ED 94`, 8 T) sets `HL` to the ULA
  bitmap byte address of the pixel at `(E = X, D = Y)` using the 48K interleaved
  layout. No flags change.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-SETAE-001] `SETAE` (`ED 95`, 8 T) sets `A = 0x80 >> (E & 7)`,
  the ULA bitmap pixel mask for X coordinate `E`. No flags change.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-JP-C-001] `JP (C)` (`ED 98`, 13 T) reads port `BC` and sets
  `PC = (PC_after_instruction & 0xC000) | ((byte << 6) & 0x3FFF)`. No flags
  change.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-LDIX-001] `LDIX` (`ED A4`, 16 T) copies `(HL)` to `(DE)` unless
  the byte equals `A` (transparent-pixel skip; the write is suppressed), then
  `HL++`, `DE++`, `BC--`.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-LDDX-001] `LDDX` (`ED AC`, 16 T) is `LDIX` with `HL--` and
  `DE++` (destination still increments).

<!-- provenance: next-spec -->
- [id: Z80N-OPC-LDIRX-001] `LDIRX` (`ED B4`, 21 T while repeating / 16 T on the
  final iteration) repeats `LDIX` while `BC != 0`.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-LDDRX-001] `LDDRX` (`ED BC`, 21 T while repeating / 16 T on the
  final iteration) repeats `LDDX` while `BC != 0`.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-LDPIRX-001] `LDPIRX` (`ED B7`, 21 T while repeating / 16 T on
  the final iteration) copies from `(HL & 0xFFF8) | (E & 7)` to `(DE)` unless
  the byte equals `A`, then `DE++`, `BC--`; `HL` is unchanged. It repeats while
  `BC != 0`.

<!-- provenance: next-spec -->
- [id: Z80N-OPC-LDWS-001] `LDWS` (`ED A5`, 14 T) copies `(HL)` to `(DE)`, then
  increments `L` (only) and `D` (only); `BC` is unchanged. Flags are those of
  `INC D` on the updated `D` (`C` preserved).

## Resolutions and Interface Decisions

<!-- provenance: decision:ADR-0033 -->
- [id: Z80N-FLAGS-BLOCK-001] The block transfers `LDIX`/`LDDX`/`LDIRX`/`LDDRX`/
  `LDPIRX` share the `LDI` flag computation (`S`, `Z`, `C` preserved; `H=0`,
  `N=0`; undocumented 5/3 from `(A + byte) & 0xFF`; `P/V = (BC != 0)`). The wiki
  prose says "no flags", but the T80N core sets the `LDI` flags for them.

<!-- provenance: decision:ADR-0033 -->
- [id: Z80N-ADDRR-A-CARRY-001] `ADD HL/DE/BC,A` clears `C` and preserves the
  other flags, per the T80N core note; `ADD HL/DE/BC,nn` leaves all flags
  unchanged.

<!-- provenance: decision:ADR-0033 -->
- [id: Z80N-STEP-BLOCK-REPEAT-001] `LDIRX`/`LDDRX`/`LDPIRX` follow the same
  single-step contract as `LDIR`: one iteration per `step()`, rewinding `PC` by
  2 and charging 21 T while `BC != 0`, and completing with `PC` past the
  instruction and 16 T when `BC` reaches 0.

<!-- provenance: decision:ADR-0033 -->
- [id: Z80N-NEXTREG-BUS-001] The hardware NextReg bus is not on the Z80 I/O bus,
  but the CPU `step()` contract exposes I/O only. `NEXTREG` therefore drives the
  documented select/access port pair on `io` (`write 0x243B = register`,
  `write 0x253B = value`; read via `io.read(0x253B)` after selecting). A Next
  machine maps those ports to its NextReg file.

<!-- provenance: decision:ADR-0033 -->
- [id: Z80N-NEXTREG-A-N-TIMING-001] `NEXTREG A,n` (`ED C7`) is listed as 12 T in
  the wiki opcode table and 17 T in the appendix prose; this slice adopts the
  table's 12 T (3 M cycles) and records the discrepancy rather than guessing a
  third value.

<!-- provenance: decision:ADR-0033 -->
- [id: Z80N-PUSH-NN-WZ-001] `PUSH nn` leaves the immediate's low byte in `WZ`
  low and preserves `WZ` high, per the T80N observation.
