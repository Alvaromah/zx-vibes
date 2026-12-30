# Agent Recipes

Task-shaped recipes for driving `zx-vibes` from a coding agent (or by hand). Every
command supports `--json` for a single machine-readable envelope. The golden rule from the
generated `AGENTS.md`/`CLAUDE.md` playbook still governs everything:

> **Never report success without running and looking.**

- [Create a game](#create-a-game)
- [Inspect the screen](#inspect-the-screen)
- [Enforce frame timing](#enforce-frame-timing)
- [Anchor scenario tests](#anchor-scenario-tests)
- [Assert beeper (sound) output](#assert-beeper-sound-output)
- [Debug hangs](#debug-hangs)
- [IM1 vs IM2 for games](#im1-vs-im2-for-games)
- [ZX Spectrum Next projects](#zx-spectrum-next-projects)

## Create a game

`zxs new` scaffolds a **playable** project — a moving, keyboard-driven sprite that passes
`zxs verify` out of the box, not just a valid loop.

```bash
zxs new my-game                      # default template: a QAOP-driven ship
zxs new my-game --template platformer # O/P to move, SPACE to jump
cd my-game
zxs verify                           # build → run → screenshot → tests, all green
zxs preview --watch                  # play it in the browser, live-reload on edits
```

The preview asks for one click/key gesture before enabling beeper audio. Its
emulation clock keeps running when the tab is hidden; canvas rendering resumes
when the tab is visible again.

What you get:

- `src/main.asm` — the game (edit this).
- `lib/screen.asm`, `lib/keys.asm` — shared screen + input primitives it `INCLUDE`s.
- `tests/smoke.test.json` — a smoke suite that **builds and asserts the actual game**
  (`../src/main.asm`), so editing `src/main.asm` and re-running `zxs verify` is a genuine
  regression check.

The tight loop for iterating (each step observes, never assumes):

```bash
zxs build --json                                # assemble src/main.asm → build/
zxs state reset                                 # this build, fresh, in .zxs/state.zxstate
zxs run --state .zxs/state.zxstate --json       # run 300 frames under the hang watchdog
zxs screen --text --state .zxs/state.zxstate    # read back what that run drew (cheap eyes)
zxs verify --json                               # the single acceptance gate
```

Every command is stateless unless you pass `--state`: a bare `zxs screen` boots
fresh and shows a machine that has not run. `state reset` after each build is
what keeps the session on the new code. Without it, `run --state` continues the
previous session's machine.

## Inspect the screen

```bash
# Run and capture a screenshot in one shot, driving input on the way:
zxs run --frames 120 --keys "5:P*40" --screenshot screen.png

# Or keep the machine in a session and look at it afterwards:
zxs state reset
zxs run --frames 120 --keys "5:P*40" --state .zxs/state.zxstate
zxs screen --text --state .zxs/state.zxstate         # 32×24 OCR grid (fast, diff-friendly)
zxs screen --png screen.png --state .zxs/state.zxstate
zxs gfx attrs --out attrs.png --state .zxs/state.zxstate   # the attribute (colour) map
```

The `run` JSON reports what changed without opening the image:

```jsonc
{
  "screen": { "nonBlankCells": 40, "attrNonBlank": 0, "border": 7, "hash": "335e3185" }
}
```

Declarative screen assertions in a `tests/*.test.json` spec:

```jsonc
{ "type": "screenChanged", "equals": true }
{ "type": "cellsNonBlank", "min": 1 }
{ "type": "pixelAt", "x": 251, "y": 99, "set": true }   // x 0–255, y 0–191
{ "type": "borderColor", "equals": 2 }
```

## Enforce frame timing

`haltSynced` is a useful cadence signal, but it is majority-based: one slow frame
can still leave it `true`. Read the explicit deadline telemetry:

```jsonc
{
  "haltSynced": true,
  "frameBudget": {
    "frameTStates": 69888,
    "measuredFrames": 299,
    "interruptFrames": 299,
    "overrunFrames": 0,
    "idleTStates": { "min": 1200, "average": 6400.5 },
    "worstFrame": { "frame": 42, "busyTStates": 68688, "idleTStates": 1200, "overrun": false }
  }
}
```

Every real-time smoke spec should include:

```jsonc
{ "type": "frameBudget", "maxOverrunFrames": 0 }
```

If it fails, `zxs trace --frames 5 --profile` reports actual contended T-states
by nearest preceding SLD function label, plus HALT-idle and interrupt time.
Routine ownership is a heuristic; unlabeled code appears as `<unmapped>`.

## Anchor scenario tests

Use `setup` to inject RAM state and `waitFor` to exclude a title/level-loading
sequence from the measured scenario:

```jsonc
{
  "build": "../src/main.asm",
  "frames": 120,
  "setup": [
    { "mem": { "selected_cave": "03", "player_lives": "03" } }
  ],
  "waitFor": {
    "type": "memEquals",
    "addr": "game_ready",
    "hex": "01",
    "maxFrames": 300
  },
  "keys": "0:P*20",
  "assert": [
    { "type": "frameBudget", "maxOverrunFrames": 0 },
    { "type": "memDelta", "addr": "player_x", "min": 1 }
  ]
}
```

The warm-up receives no scheduled scenario input. Once ready, input/checkpoint
frames, counters, and delta/screen baselines restart at zero. In contrast,
`--keys` frames on `run --state` are relative to each individual run invocation,
not to the persisted session lifetime.

## ZX Spectrum Next projects

Start with `zxs new my-next --template next` (or `zxs new my-next --machine zxnext`),
or set `"machine": "zxnext"` in `zx.config.json` (or pass `--machine zxnext`).
Existing Next source: `zxs init --machine zxnext`. The loop is the same, with
Z80N instructions, `.nex` output, Next video, AY/TurboSound/DAC audio, zxnDMA
and v2 sessions:

```bash
zxs new my-next --template next
zxs build --nex --json
zxs state reset --machine zxnext --state .zxs/state.zxstate
zxs run --state .zxs/state.zxstate --frames 120 --screenshot next.png --json
zxs run --wav next.wav --frames 120 --json   # stereo 16-bit Next audio capture
zxs screen --png screen.png --state .zxs/state.zxstate
zxs preview --blank --machine zxnext
```

Next video features (palettes, ULA/ULANext, Layer 2, sprites, tilemap,
LoRes/Timex, copper, raster splits) render through the same screenshot/screen
paths, while `run --wav` captures AY/TurboSound, DAC, beeper/MIC and Pi audio
as stereo 44.1 kHz WAV (preview audio remains beeper-only for Next). `zxs setup`
installs the Next reference, `next-profile` skill (including the direct-boot
IM 2 pattern) and the tested `next-copper-split` recipe. `screen --text` still
OCRs the ULA bitmap only. Full guide: [`next.md`](next.md).

## Assert beeper (sound) output

The emulator counts speaker edges (port `0xFE` bit 4). After a run, the JSON carries them
under `audio`:

```bash
zxs run --json         # → { "audio": { "beeperEdges": 128, "portFEWrites": 130, ... } }
```

Turn that into a gate with a declarative assertion (`min`/`max` both optional):

```jsonc
{ "type": "beeperEdges", "min": 1 }     // fails if the program made no sound
```

If `beeperEdges` is `0`, the program never toggled the speaker — check that you `out (0xFE), a`
with bit 4 flipping, and that you actually reach that code.

## Debug hangs

`zxs run` reports `status: "ok" | "hang" | "breakpoint" | "watchpoint"`. A `hang` verdict
carries a `kind` so you know *why*:

| `kind`        | Meaning |
| ------------- | ------- |
| `di-halt`     | `HALT` with interrupts disabled — nothing will ever wake it. |
| `tight-loop`  | Spinning on a small PC range with no forward progress. |
| `pc-in-rom`   | Execution left the program into ROM and never came back (a wild `JP`/`RET` — check the stack; or a ROM routine such as `rst 0x10` that needs the system variables, which are zero because `zxs` starts your program without the ROM's start-up). A busy IM1 game is not flagged: the whole frame must run in ROM. |
| `sp-corrupt`  | The stack pointer walked into an implausible place. |
| `rom-error`   | Dropped into a ROM error routine. |

Tools for the diagnosis. Run on a session, so the machine that hung is saved and the
other commands can look at it; without `--state` each of them boots the program fresh
and shows its entry state instead:

```bash
zxs state reset                                        # this build, fresh, into the session
zxs run --state .zxs/state.zxstate --json              # status + hang.kind + final registers
zxs regs --state .zxs/state.zxstate                    # PC/SP/flags of the hung machine
zxs disasm PC --count 12 --state .zxs/state.zxstate    # what is it about to execute?
zxs trace --frames 5 --profile                         # a fresh run: T-states by routine + HALT idle
zxs break add draw_player                              # a label, file.asm:line or an address; then
zxs state reset                                        #   start again, and
zxs run --state .zxs/state.zxstate --until-break       #   run to the breakpoint
zxs step 10 --state .zxs/state.zxstate                 # single-step from there
```

Put the breakpoint where stepping can go on. `zxs step` does not take the frame
interrupt, so from a `HALT` it shows the same `HALT` again: break on the instruction
after it. A breakpoint on the address the session is already at (the entry, right after
`state reset`) is passed, not hit, until execution comes back to it.

A `haltSynced: true` run means the loop reached `HALT` for most frame
interrupts. Require `frameBudget.overrunFrames: 0` as the deadline proof;
`haltSynced: false` with `status: ok` usually means the loop is free-running or
interrupts are off.

## IM1 vs IM2 for games

The default ZX Spectrum interrupt mode is **IM1**: every 50 Hz interrupt jumps to the ROM
handler at `0x0038`, which scans the keyboard, updates `FRAMES`, etc., then returns. That is
perfectly fine for most small games — the scaffolded starters use it (`ei` + `halt`).

The catch for **larger** games: the ROM handler costs about 1k T-states of every frame, and it
indexes the system variables through `IY`, so a game that repurposes `IY` gets memory
scribbled wherever `IY` points. The fix is **IM2** with your own tiny handler in RAM: you own
the whole frame, `IY` is yours, and the timing is exact and predictable. You then read the
keyboard yourself, because the ROM no longer scans it.

A minimal, self-contained IM2 setup (verified: `status: ok`, `haltSynced: true`, `im: 2`, PC
stays in your code, and the counter increments once per frame):

```z80asm
        DEVICE ZXSPECTRUM48
        ORG 0x8000

TABLE   equ 0xFE00          ; 257-byte vector table, page 0xFE
VECTOR  equ 0xFDFD          ; the word 0xFDFD sits in the table → CPU dispatches here
COUNTER equ 0xBF00          ; frames the ISR has serviced (proof it runs)

start:
        di
        ; Fill 257 bytes at 0xFE00 with 0xFD. Because every byte is identical, the
        ; 16-bit vector the CPU reads is 0xFDFD no matter which byte the bus presents
        ; during interrupt acknowledge — robust across emulators and real hardware.
        ld hl, TABLE
        ld (hl), 0xFD
        ld de, TABLE + 1
        ld bc, 256
        ldir
        ; Plant `JP isr` at 0xFDFD, where IM2 will jump.
        ld a, 0xC3          ; JP opcode
        ld (VECTOR), a
        ld hl, isr
        ld (VECTOR + 1), hl
        xor a
        ld (COUNTER), a
        ld a, 0xFE          ; I = table page → vectors resolve inside 0xFE00..0xFF00
        ld i, a
        im 2
        ei
main:
        halt                ; released by YOUR interrupt, not the ROM's
        ; ... your per-frame game logic here ...
        jr main

isr:
        push af
        ld a, (COUNTER)
        inc a
        ld (COUNTER), a     ; do your frame work here; keep it short
        pop af
        ei
        reti
```

Rule of thumb: start in IM1 (the scaffold default). Reach for IM2 only when you want the
whole frame to yourself — smooth raster effects, tight timing, or a free `IY` register.
