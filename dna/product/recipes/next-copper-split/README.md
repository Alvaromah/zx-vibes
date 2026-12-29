# next-copper-split — NextReg fallback + copper raster split on the Next

A small ZX Spectrum Next program that proves three Next behaviours at once:
Z80N instructions (`SWAPNIB`, `MIRROR`, `NEXTREG`), a copper `WAIT`/`MOVE`
raster split of the fallback colour at line 100, and a direct-boot **IM 2**
frame loop (the Next profile ships no ROM ISR). See the
[Next profile skill](../../skills/next-profile.md) and the generated
[`next-machine.md`](../../reference/next-machine.md) /
[`next-video.md`](../../reference/next-video.md) reference.

## The setup

1. Store a Z80N sentinel (`0x12` → `SWAPNIB` → `MIRROR` = `0x84`) at `0x9001`.
2. Hide the ULA with `nextreg 0x68, 0x80` and show the fallback colour
   `nextreg 0x4A, 0xE3` (magenta).
3. Upload a copper program through `nextreg 0x60, a`:
   `WAIT line 100 dot 0`, `MOVE 0x4A, 0x0C` (green), `HALT`; enable copper
   mode 3 with `nextreg 0x62, 0xC0`.
4. Map RAM page `0x20` at `0x0000` (`nextreg 0x50, 0x20`), put the ISR address
   at `0x00FF` (I=0, data bus `0xFF`), `im 2; ei`, and `halt` in the loop.
5. The ISR increments a frame counter at `0x9002`, re-enables interrupts and
   returns with `reti`.

## The proof (`test.json`)

The spec declares `"machine": "zxnext"`, so it assembles with the Z80N target
and runs on the Next profile. It asserts the healthy HALT-synced loop
(`status ok`, `haltSynced true`, `frameBudget maxOverrunFrames 0`), the border
colour, `screenChanged` (the rendered copper split/fallback differs from the
blank start), the `0x2A` completion sentinel, the `0x84` Z80N sentinel and a
non-zero IM 2 frame counter.
