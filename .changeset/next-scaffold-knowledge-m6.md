---
"@zx-vibes/toolkit": minor
---

Add the ZX Spectrum Next M6 scaffolding and knowledge-pack slice (ADR-0038).

- `zxs new --template next` (and `--machine zxnext`) scaffolds a Next project
  with a Z80N/NextReg/copper/IM 2 starter, Next smoke suite, `zx.config.json`
  with `machine: "zxnext"` and a Next playbook; `zxs init --machine zxnext`
  onboards an existing Next repo with a Next config/smoke suite/playbook.
  Conflicting 48K/Next template/machine combinations fail loud.
- Test specs accept an optional per-spec `machine` (`48k`/`zxnext`) override.
- The embedded knowledge pack now includes generated Next reference docs
  (`z80n-opcodes`, `nex-format`, `next-machine`, `next-video`,
  `next-advanced-video`, `next-audio`), a `next-profile` skill (including the
  direct-boot IM 2 pattern), and the CI-tested `next-copper-split` recipe,
  installed by `zxs setup` alongside the 48K pack.
