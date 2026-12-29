# ZX Spectrum Next `.nex` File Format

Status: M2 slice. Normative reference for `readNex`/`writeNex` in
`@zx-vibes/machine` (`packages/machine/src/nex-format.mjs`). The supported
official versions are V1.0, V1.1 and V1.2 (SpecNext Wiki NEX file format,
oldid 11883). V1.3 is a non-official extension and is rejected loudly.

## Layout

<!-- provenance: next-spec -->
- [id: NEX-FORMAT-LAYOUT-001] A `.nex` file is a 512-byte header, followed by
  optional blocks in this fixed order: a 512-byte palette block (only when the
  loading-screen flags bit 7 is clear and Layer 2 or Lo-Ro is present), then
  the loading-screen data blocks for every set flag — Layer 2 49152 bytes (bit
  0), ULA 6912 (bit 1), Lo-Res 12288 (bit 2), Hi-Res 12288 (bit 3), Hi-Colour
  12288 (bit 4) — then 16 KiB raw bank data, then optional custom trailing data
  the parser ignores.

<!-- provenance: next-spec -->
- [id: NEX-FORMAT-HEADER-001] All multi-byte header fields are little-endian:
  offset 0 `"Next"`; 4 version string (`"V1.0"`/`"V1.1"`/`"V1.2"`); 8 RAM
  required (0=768K, 1=1792K); 9 number of 16K banks; 10 loading-screen flags
  (bits 7/4/3/2/1/0 = no-palette/Hi-Colour/Hi-Res/Lo-Res/ULA/Layer2); 11 border
  0..7; 12 SP; 14 PC; 16 extra files; 18..129 one 0/1 flag per 16K bank 0..111;
  130 loading bar; 131 bar colour; 132 loading delay; 133 start delay; 134
  preserve NextRegs (0/1); 135..137 required core major/minor/subminor; 138
  Hi-Res colour / Layer-2 palette offset; 139 entry bank (V1.2); 140 file-handle
  address (V1.2).

<!-- provenance: next-spec -->
- [id: NEX-FORMAT-BANKS-001] Bank data appears in the fixed order
  `5,2,0,1,3,4,6,7,8,9,...,111`; only banks whose header flag byte is 1 are
  present. The count byte at offset 9 must equal the number of flagged banks
  (0..112). Each present bank is exactly 16384 bytes; V1.0/V1.1 files have no
  entry-bank/file-handle fields and parse them as 0.

<!-- provenance: next-spec -->
- [id: NEX-FORMAT-VALIDATE-001] `readNex` rejects: a file shorter than 512
  bytes; a wrong signature; any version other than V1.0/V1.1/V1.2; a RAM-required
  byte other than 0/1; loading-screen flag bits outside 0x80/0x10/0x08/0x04/
  0x02/0x01; a border above 7; a bank flag other than 0/1; a declared bank count
  that disagrees with the bank map; a preserve-NextRegs byte other than 0/1; an
  entry bank above 111; and any truncated palette/screen/bank block.

## Writer and boot semantics

<!-- provenance: next-spec -->
- [id: NEX-FORMAT-WRITE-001] `writeNex` emits V1.2 with the given banks (padded
  with zeros to 16384 bytes), PC, SP (default `0xFF00`), border (default 7), RAM
  required (default 1), entry bank (default 0), preserve-NextRegs (default
  false) and required core (default `0.0.0`). M2 writes no loading screens or
  palette: loading-screen flags are `0x80` (no palette block) and no screen
  bits set; bank data is ordered as above; the file-handle address and extra
  files are 0.

<!-- provenance: decision:ADR-0034 -->
- [id: NEX-BOOT-001] Booting a `.nex` without NextZXOS: create a reset
  `NextMachine` (direct-boot registers, RAM zero), load every bank into its
  pages (`bank*2`, `bank*2+1`), map the header entry bank into 16K slot 3
  (`0xC000-0xFFFF`, i.e. MMU slots 6/7 = pages `entryBank*2`, `entryBank*2+1`),
  set `SP = header.sp` (a header SP of 0 is treated as unspecified → `0xFF00`),
  `PC = header.pc`, border = header border, IFF1/IFF2 = 0 and IM = 1. Loading
  screen/palette blocks are skipped; `preserveNextRegs` is honoured against the
  reset NextReg defaults (a fresh direct boot is already reset, so 0 and 1
  coincide in M2 except for caller-preloaded registers). A header PC of 0
  means "load only" and is rejected by the toolkit's run/verify path.

<!-- provenance: decision:ADR-0034 -->
- [id: NEX-EXPORT-FLATTEN-001] `state export --nex` flattens a Next session to the
  standard NEX layout: banks are emitted in their 16K identities, PC/SP/border
  are copied, and the entry bank is 0 (slot 3 at 0xC000). Non-default MMU
  mappings of 0x4000-0xBFFF are therefore not representable in `.nex`; the
  `.zxstate` v2 session preserves them exactly.
