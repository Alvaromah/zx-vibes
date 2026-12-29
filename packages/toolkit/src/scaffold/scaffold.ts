// Scaffold services — `new` / `init` / `clean` (cli.md CLI-PROD-NEW-001 +
// CLI-PROD-OUT-NEW-001, CLI-PROD-INIT-001 + CLI-PROD-EDGE-004, CLI-PROD-CLEAN-001;
// config-schema.md CFG-PROD-*; knowledge-pack.md KP-PROD-CONTENT-PLAYBOOK-001).
//
// These are the project-bootstrap verbs of the loop:
//   - `new <name>`  scaffolds a fresh project DIRECTORY that `zxs verify` PASSES out
//                   of the box (zx.config.json + an entry .asm that assembles and runs
//                   clean + a green tests/ smoke suite + the agent playbook).
//   - `init`        lays the same toolkit contract INTO an existing directory,
//                   non-destructively (idempotent; never clobbers a present file
//                   unless `--force`), reporting what it created vs skipped.
//   - `clean`       removes the generated artifacts (`build/` + `.zxs/`) so the next
//                   attempt starts clean; an absent dir is a success, not an error.
//
// `new` vs `init` (the two entry points differ by intent):
//   - `new <name> [--template game|platformer]` emits a REAL, playable starter — a
//     moving on-screen sprite you drive from the keyboard (`game` = a QAOP ship,
//     `platformer` = O/P + SPACE jump), a shared `lib/`, and a smoke suite that builds
//     and asserts the actual game (CFG-PROD-FIELD-TEMPLATE-001). The template content
//     lives in `./templates.ts`, seeded byte-for-byte from `starters/` (the npm package
//     ships only bin/dist/assets, so it can't read `starters/` at runtime).
//   - `init` onboards an EXISTING repo with only the toolkit contract + a self-contained
//     smoke suite (no `src/` — the repo brings its own entry). It stays minimal on
//     purpose: {@link ENTRY_ASM} / {@link SMOKE_TEST_JSON} below.
// The full knowledge pack (skills + reference + recipes) is still installed separately by
// `zxs setup` (Slice 11); here we ship only the minimal agent playbook the scaffold
// mandates (KP-PROD-CONTENT-PLAYBOOK-001), not the whole pack.

import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';
import type { Command } from 'commander';
import {
  DEFAULT_ASSEMBLER,
  DEFAULT_ORG,
  DEFAULT_OUT_DIR,
  normalizeMachine,
  resolveConfig,
} from '../config/config.js';
import { successEnvelope, userError, type SuccessEnvelope } from '../output/envelope.js';
import { ZXS_DIR } from '../state/persist.js';
import type { CommandContext } from '../registry.js';
import {
  GAME_MAIN_ASM,
  GAME_SMOKE_TEST_JSON,
  LIB_KEYS_ASM,
  LIB_SCREEN_ASM,
  NEXT_MAIN_ASM,
  NEXT_PLAYBOOK,
  NEXT_SMOKE_TEST_JSON,
  PLATFORMER_MAIN_ASM,
  PLATFORMER_SMOKE_TEST_JSON,
} from './templates.js';

/** The default `--template` (CLI-PROD-NEW-001). */
export const DEFAULT_TEMPLATE = 'game';
/** The published package name recorded in a generated `zx.config.json` `toolkit` field. */
export const TOOLKIT_ID = '@zx-vibes/toolkit';
/** The conventional entry path a generated project configures (config-schema.md example). */
export const SCAFFOLD_ENTRY = 'src/main.asm';

// --- the minimal `init` contract content (a self-contained toolchain proof: derived
//     from this toolkit's own proven-green verify/test fixtures) ------------------

/**
 * The minimal entry program `init` lays into `tests/smoke.asm`: a HALT-synced 48K loop.
 * It assembles with the embedded `@zx-vibes/asm`, sets the border (a port-0xFE write),
 * enables IM 1 interrupts, and idles in `halt`/`jr` — so a fresh 300-frame `run` reports
 * `status:"ok"` with `haltSynced:true` (no hang). This is the shape the smoke suite needs
 * to pass on its own, independent of whatever entry the onboarded repo supplies.
 * (`new` ships a richer, playable entry instead — see `./templates.ts`.)
 */
export const ENTRY_ASM = [
  '; Minimal zx-vibes entry point — a HALT-synced ZX Spectrum 48K game loop.',
  '; Assembles with the embedded @zx-vibes/asm and runs clean under `zxs verify`.',
  '        ORG 0x8000',
  'start:',
  '        ld sp, 0xFF00      ; a safe stack high in RAM',
  '        ld a, 2            ; border = red (also proves a port-0xFE write)',
  '        out (0xFE), a',
  '        ld a, 0x2A         ; a token byte...',
  '        ld (0x9000), a     ; ...stored so memEquals @0x9000 == 0x2A is provable',
  '        im 1               ; interrupt mode 1 (the ROM 50 Hz frame interrupt)',
  '        ei                 ; enable interrupts so HALT releases each frame',
  'main:',
  '        halt               ; wait for the frame interrupt (HALT-synced loop)',
  '        jr main',
  '',
].join('\n');

/**
 * The green smoke suite: one self-contained spec proving the toolchain end-to-end —
 * the program runs to `status:"ok"`, the loop is HALT-synced, and the border is the
 * expected colour. Its `smoke.asm` lives beside the spec in `tests/`, so the proof
 * stays green regardless of the project's own sources (the sandbox roots at the
 * project root, so a spec may also build `../src/…`, but this one deliberately does not).
 */
export const SMOKE_TEST_JSON = `${JSON.stringify(
  {
    build: 'smoke.asm',
    frames: 30,
    assert: [
      { type: 'status', equals: 'ok' },
      { type: 'haltSynced', equals: true },
      { type: 'frameBudget', maxOverrunFrames: 0 },
      { type: 'borderColor', equals: 2 },
    ],
  },
  null,
  2,
)}\n`;

/** Minimal Next entry laid into `tests/smoke.asm` by `zxs init --machine zxnext`. */
export const NEXT_ENTRY_ASM = [
  '; Minimal zx-vibes entry point — a HALT-synced ZX Spectrum Next loop.',
  '; Direct boot has no ROM ISR, so it installs its own IM 2 handler.',
  '        ORG 0x8000',
  'start:',
  '        ld sp, 0xFF00',
  '        ld a, 2',
  '        out (0xFE), a',
  '        ld a, 0x12',
  '        swapnib',
  '        mirror',
  '        ld (0x9001), a',
  '        nextreg 0x50, 0x20',
  '        ld hl, isr',
  '        ld (0x00FF), hl',
  '        xor a',
  '        ld i, a',
  '        im 2',
  '        ei',
  '        ld a, 0x2A',
  '        ld (0x9000), a',
  'main:',
  '        halt',
  '        jr main',
  'isr:',
  '        push af',
  '        ld a, (0x9002)',
  '        inc a',
  '        ld (0x9002), a',
  '        pop af',
  '        ei',
  '        reti',
  '',
].join('\n');

/** Green Next smoke suite for `zxs init --machine zxnext`. */
export const NEXT_INIT_SMOKE_TEST_JSON = `${JSON.stringify(
  {
    build: 'smoke.asm',
    machine: 'zxnext',
    frames: 30,
    assert: [
      { type: 'status', equals: 'ok' },
      { type: 'haltSynced', equals: true },
      { type: 'frameBudget', maxOverrunFrames: 0 },
      { type: 'borderColor', equals: 2 },
      { type: 'memEquals', addr: '0x9000', hex: '2A' },
      { type: 'memEquals', addr: '0x9001', hex: '84' },
      { type: 'memInRange', addr: '0x9002', min: 1, max: 40 },
    ],
  },
  null,
  2,
)}\n`;

/** Ignore the generated artifacts `clean` removes. */
export const GITIGNORE = ['build/', '.zxs/', ''].join('\n');

/**
 * The minimal agent playbook (KP-PROD-CONTENT-PLAYBOOK-001) written to both `AGENTS.md`
 * and `CLAUDE.md`. It encodes the one operating rule — *never report success without
 * running and looking* — and points at the loop. The FULL knowledge pack (skills +
 * reference + recipes) is installed separately by `zxs setup` (cli.md CLI-PROD-SETUP-001).
 * Prose is Incidental (CLI-PROD-FREE-001 / KP-PROD-FREE-001).
 */
export const PLAYBOOK = `# Agent Playbook — zx-vibes (ZX Spectrum 48K)

This project is built, run, and **proven** with the \`zxs\` toolkit
(\`@zx-vibes/toolkit\`). One rule governs everything:

> **Never report success without running and looking.**

A program that assembles is not a program that works. Always close the loop:

1. \`zxs build --json\` — assemble \`src/main.asm\` into \`build/\`.
2. \`zxs state reset\` — put this build, fresh, into the session \`.zxs/state.zxstate\`.
3. \`zxs run --state .zxs/state.zxstate --json\` — run it for 300 frames under the hang watchdog.
4. \`zxs screen --text --state .zxs/state.zxstate\` — read back what that run drew (cheap eyes).
5. \`zxs verify --json\` — the single acceptance gate: build -> run -> screenshot -> tests.

Every \`zxs\` command boots fresh unless you pass \`--state\`, so a bare \`zxs screen\`
shows a machine that has not run. Reset the session after every build so it holds the
new code; without the reset, \`run --state\` continues the old session.

\`run\` must report \`status:"ok"\`, \`haltSynced:true\`, and
\`frameBudget.overrunFrames:0\`; an occasional missed frame can hide behind a healthy
majority-based HALT signal, so keep a \`frameBudget\` assertion in real-time specs.
Measurement starts at the first HALT that an interrupt resumes, and every later frame
boundary counts, one-off work such as drawing a title or building a level included.
Do slow set-up before your first HALT, split it across frames, or anchor the spec
with \`waitFor\` (the measured run, and its budget, start at readiness).

Your program starts at its \`ORG\` from the power-on state, without the ROM's start-up.
The system variables are zero, so the ROM's keyboard scan is unusable (no key for the
first 256 frames, then wrong codes), and ROM routines that need the system variables
(\`rst 0x10\` printing) crash. Read the keyboard ports yourself and print with your own
routine (knowledge-pack skill \`interrupts-im1-im2\`).

\`zxs verify\` exits \`0\` only when the build succeeds, the run does **not** hang, and
every spec under \`tests/\` passes. Treat any non-zero exit as "not done yet".

Useful observation/debug commands: \`zxs regs\`, \`zxs mem read <addr>\`,
\`zxs disasm <spec>\`, \`zxs step\`, \`zxs trace\`, \`zxs test tests/\`. Add
\`--state .zxs/state.zxstate\` to \`regs\`, \`mem\`, \`disasm\`, \`step\` or \`trace\` to
inspect the session instead of a fresh boot. Remove generated artifacts with \`zxs clean\`.

This is a minimal starting playbook. Install the full knowledge pack (skills,
reference docs, recipes) with \`zxs setup --agent <codex|claude>\`.

## ZX Spectrum Next

The Next profile is opt-in: set \`"machine": "zxnext"\` in \`zx.config.json\`, or
pass \`--machine zxnext\` (or \`ZXS_MACHINE=zxnext\`). Scaffold one with
\`zxs new <name> --template next\` (or \`--machine zxnext\`); onboard existing Next
source with \`zxs init --machine zxnext\`. The assembler targets Z80N, the screen
renders the Next compositor, \`zxs build --nex\` emits a \`.nex\` V1.2 image, and
\`zxs run --wav next.wav\` captures stereo Next audio. There is no NextZXOS ROM
ISR in direct boot: install your own IM 2 handler (see the \`next-profile\` skill
and the \`next-copper-split\` recipe in the installed knowledge pack) rather than
\`im 1; ei; halt\`. 48K projects keep working unchanged.
`;

// --- envelopes --------------------------------------------------------------

/** `new` success envelope (no rich JSON contract beyond CLI-PROD-OUT-NEW-001 exit codes). */
export type NewEnvelope = SuccessEnvelope<{
  name: string;
  /** Portable (relative, `/`-separated) path to the created project directory. */
  dir: string;
  template: string;
  /** Project-relative paths of the files written (sorted). */
  files: string[];
  next: string[];
}>;

/** `init` success envelope — reports created vs preserved files (CLI-PROD-EDGE-004). */
export type InitEnvelope = SuccessEnvelope<{
  /** Files written (project-relative, sorted). */
  created: string[];
  /** Files left untouched because they already existed (project-relative, sorted). */
  skipped: string[];
  force: boolean;
  next: string[];
}>;

/** `clean` success envelope — the exact `{ ok, stage:"clean", removed:[…] }` shape (CLI-PROD-CLEAN-001). */
export type CleanEnvelope = SuccessEnvelope<{
  removed: string[];
}>;

// --- options ----------------------------------------------------------------

export interface NewOptions {
  /** The project (directory) name to create. */
  name: string;
  /** Project root the directory is created under (defaults to `process.cwd()`). */
  cwd?: string | undefined;
  /** `--template <game|platformer|next>` (default `game`, or `next` with `--machine zxnext`). */
  template?: string | undefined;
  /** `--machine <48k|zxnext>`; `zxnext` selects the Next starter when no template is given. */
  machine?: string | undefined;
}

export interface InitOptions {
  /** The existing directory to onboard (defaults to `process.cwd()`). */
  cwd?: string | undefined;
  /** `--force`: overwrite managed files instead of preserving present ones. */
  force?: boolean | undefined;
  /** `--machine <48k|zxnext>` (default 48k); `zxnext` writes a Next config and smoke suite. */
  machine?: string | undefined;
}

export interface CleanOptions {
  /** The project root to clean (defaults to `process.cwd()`). */
  cwd?: string | undefined;
}

// --- new --------------------------------------------------------------------

/**
 * Scaffold a fresh project directory (CLI-PROD-NEW-001). Validates the name, fails
 * (USER_ERROR, exit 1) if the target directory already exists (CLI-PROD-OUT-NEW-001),
 * then writes the minimal verify-passing project. Returns the `new` envelope.
 */
export function runNew(options: NewOptions): NewEnvelope {
  const cwd = resolve(options.cwd ?? process.cwd());
  const name = options.name;
  validateProjectName(name);

  const machineChoice = options.machine !== undefined ? normalizeMachine(options.machine) : undefined;
  const requestedTemplate = (options.template ?? '').trim();
  const template = requestedTemplate || (machineChoice === 'zxnext' ? 'next' : DEFAULT_TEMPLATE);
  validateTemplate(template);
  const spec = TEMPLATES[template]!;
  const machine = machineChoice ?? spec.machine ?? '48k';
  if (template === 'next' && machine !== 'zxnext') {
    throw userError('--template next requires the zxnext machine profile (use --machine zxnext)', 'new');
  }
  if (requestedTemplate !== '' && template !== 'next' && machine === 'zxnext') {
    throw userError(`--template ${template} is a 48K starter; use --template next for zxnext`, 'new');
  }
  const dir = resolve(cwd, name);
  if (existsSync(dir)) {
    throw userError(`Cannot create project "${name}": the target directory already exists`, 'new');
  }

  const files = writeFiles(dir, newProjectFiles(name, template, machine), false).created;
  return successEnvelope('new', {
    name,
    dir: portableRel(dir, cwd),
    template,
    files,
    next: [`cd ${name}`, 'zxs verify', 'zxs preview --watch'],
  });
}

/**
 * The playable starters `new --template` can emit. Each supplies a `src/main.asm` (with a
 * `__NAME__` placeholder for the project name) and a `tests/smoke.test.json` that builds
 * and asserts that entry; both INCLUDE the shared `lib/` modules. Content is byte-seeded
 * from `starters/` (see `./templates.ts`).
 */
const TEMPLATES: Record<
  string,
  { main: string; smoke: string; lib: boolean; playbook: string; machine?: 'zxnext' }
> = {
  game: { main: GAME_MAIN_ASM, smoke: GAME_SMOKE_TEST_JSON, lib: true, playbook: PLAYBOOK },
  platformer: {
    main: PLATFORMER_MAIN_ASM,
    smoke: PLATFORMER_SMOKE_TEST_JSON,
    lib: true,
    playbook: PLAYBOOK,
  },
  next: {
    main: NEXT_MAIN_ASM,
    smoke: NEXT_SMOKE_TEST_JSON,
    lib: false,
    playbook: NEXT_PLAYBOOK,
    machine: 'zxnext',
  },
};

/** The template names `new --template` accepts (help text + error messages). */
export const TEMPLATE_NAMES = Object.keys(TEMPLATES);

/**
 * Validate a `--template` choice. An unknown name fails fast (USER_ERROR) listing the
 * valid set, rather than silently scaffolding the default — a wrong `--template` should be
 * visible, not swallowed.
 */
function validateTemplate(template: string): void {
  if (!Object.prototype.hasOwnProperty.call(TEMPLATES, template)) {
    throw userError(
      `Unknown template "${template}": choose one of ${TEMPLATE_NAMES.join(', ')}`,
      'new',
    );
  }
}

/**
 * The file set a fresh project ships (relative path -> content). Unlike `init`, `new`
 * writes a real `src/main.asm` (the selected template, with `__NAME__` filled in) plus the
 * shared `lib/`; the smoke suite builds and asserts that actual entry (`../src/main.asm`),
 * so editing the game and re-running `zxs verify` is a genuine regression check.
 */
function newProjectFiles(name: string, template: string, machine: string): Array<[string, string]> {
  const spec = TEMPLATES[template] ?? TEMPLATES[DEFAULT_TEMPLATE]!;
  const main = spec.main.split('__NAME__').join(name);
  const playbook = spec.playbook.split('__NAME__').join(name);
  const entries: Array<[string, string]> = [
    ['zx.config.json', configJson({ name, template, machine })],
    [SCAFFOLD_ENTRY, main],
  ];
  if (spec.lib) {
    entries.push(['lib/screen.asm', LIB_SCREEN_ASM], ['lib/keys.asm', LIB_KEYS_ASM]);
  }
  entries.push(
    ['tests/smoke.test.json', spec.smoke],
    ['AGENTS.md', playbook],
    ['CLAUDE.md', playbook],
    ['.gitignore', GITIGNORE],
  );
  return entries;
}

/**
 * Validate a project name (CLI-PROD-OUT-NEW-001: an invalid name exits 1). The exact
 * rule is Incidental (the spec only says "invalid"); we require a single safe directory
 * segment — letters, digits, dot, hyphen, underscore — which rejects empty names, `.`/
 * `..`, path separators, whitespace, and filesystem-reserved/control characters.
 */
function validateProjectName(name: string): void {
  if (name.trim() === '') {
    throw userError('Invalid project name: the name must not be empty', 'new');
  }
  if (name === '.' || name === '..') {
    throw userError(`Invalid project name: "${name}"`, 'new');
  }
  if (!/^[A-Za-z0-9._-]+$/.test(name)) {
    throw userError(
      'Invalid project name: use letters, digits, ".", "-" or "_" (no spaces or path separators)',
      'new',
    );
  }
}

// --- init -------------------------------------------------------------------

/**
 * Scaffold the toolkit contract into an existing directory (CLI-PROD-INIT-001):
 * `zx.config.json`, a `tests/` smoke suite, and the `AGENTS.md`/`CLAUDE.md` playbook.
 * Non-destructive (CLI-PROD-EDGE-004): a present file is preserved (reported under
 * `skipped`) unless `--force`. Never fails on present files; idempotent.
 */
export function runInit(options: InitOptions = {}): InitEnvelope {
  const cwd = resolve(options.cwd ?? process.cwd());
  const force = options.force ?? false;
  const name = basename(cwd) || 'zx-project';
  const machine = normalizeMachine(options.machine ?? '48k');

  const { created, skipped } = writeFiles(cwd, initProjectFiles(name, machine), force);
  return successEnvelope('init', {
    created,
    skipped,
    force,
    next: ['zxs test tests/ --json', 'zxs verify --json'],
  });
}

/**
 * The toolkit-contract file set `init` lays down (CLI-PROD-INIT-001). NB: no
 * `src/main.asm` — `init` onboards a repo that supplies its own entry; it only adds the
 * contract + the self-contained smoke suite (which proves the toolchain on its own).
 */
function initProjectFiles(name: string, machine: string): Array<[string, string]> {
  const next = machine === 'zxnext';
  const playbook = next ? NEXT_PLAYBOOK.split('__NAME__').join(name) : PLAYBOOK;
  return [
    ['zx.config.json', configJson({ name, machine })],
    ['tests/smoke.asm', next ? NEXT_ENTRY_ASM : ENTRY_ASM],
    ['tests/smoke.test.json', next ? NEXT_INIT_SMOKE_TEST_JSON : SMOKE_TEST_JSON],
    ['AGENTS.md', playbook],
    ['CLAUDE.md', playbook],
  ];
}

// --- clean ------------------------------------------------------------------

/**
 * Remove the generated artifacts (CLI-PROD-CLEAN-001): the configured output directory
 * (default `build/`) and the `.zxs/` session/cache dir. Reports the paths actually
 * removed; an absent directory is silently skipped (absence is a success, not an error).
 */
export function runClean(options: CleanOptions = {}): CleanEnvelope {
  const cwd = resolve(options.cwd ?? process.cwd());
  const { targets, entry } = cleanTargets(cwd);
  // `outDir` comes from user config and is deleted recursively, so check every target
  // before removing anything: `"outDir": "."` used to delete the whole project.
  const doomed = targets.map((target) => {
    const abs = resolve(cwd, target);
    if (!isStrictlyInside(abs, cwd)) {
      throw userError(
        `Refusing to clean "${target}": it is not a directory inside the project. ` +
          'Point "outDir" in zx.config.json at a subdirectory such as "build".',
        'clean',
      );
    }
    if (entry !== undefined && isStrictlyInside(resolve(cwd, entry), abs)) {
      throw userError(
        `Refusing to clean "${target}": it contains the entry source "${entry}".`,
        'clean',
      );
    }
    return abs;
  });
  const removed: string[] = [];
  for (const abs of doomed) {
    if (existsSync(abs)) {
      rmSync(abs, { recursive: true, force: true });
      removed.push(portableRel(abs, cwd));
    }
  }
  removed.sort();
  return successEnvelope('clean', { removed });
}

/** Whether `path` lies strictly below `root` (not `root` itself, not outside it). */
function isStrictlyInside(path: string, root: string): boolean {
  const rel = relative(root, path);
  return rel !== '' && !isAbsolute(rel) && rel.split(/[\\/]/)[0] !== '..';
}

/**
 * The directories `clean` targets: the resolved `outDir` (default `build`) plus `.zxs`,
 * and the configured entry (so a target that holds the source is refused). Config
 * resolution is best-effort — an invalid `zx.config.json` must not block cleaning
 * `.zxs/`, so we fall back to the default output directory.
 */
function cleanTargets(cwd: string): { targets: string[]; entry: string | undefined } {
  let outDir = DEFAULT_OUT_DIR;
  let entry: string | undefined;
  try {
    const resolved = resolveConfig({ cwd });
    outDir = resolved.outDir;
    entry = resolved.entry;
  } catch {
    outDir = DEFAULT_OUT_DIR;
  }
  return { targets: [...new Set([outDir, ZXS_DIR])], entry };
}

// --- shared helpers ---------------------------------------------------------

/** Build a `zx.config.json` body (CFG-PROD-* defaults; `template` is optional metadata). */
function configJson(meta: { name: string; template?: string; machine?: string }): string {
  const config: Record<string, string> = {
    name: meta.name,
    entry: SCAFFOLD_ENTRY,
    org: DEFAULT_ORG,
    assembler: DEFAULT_ASSEMBLER,
    outDir: DEFAULT_OUT_DIR,
  };
  if (meta.template !== undefined) config.template = meta.template;
  if (meta.machine === 'zxnext') config.machine = 'zxnext';
  config.toolkit = TOOLKIT_ID;
  return `${JSON.stringify(config, null, 2)}\n`;
}

/**
 * Write a file set under `root`. With `force` false, a present file is left untouched
 * and reported under `skipped`; otherwise it is (over)written and reported under
 * `created`. Returns both lists, project-relative and sorted.
 */
function writeFiles(
  root: string,
  entries: Array<[string, string]>,
  force: boolean,
): { created: string[]; skipped: string[] } {
  const created: string[] = [];
  const skipped: string[] = [];
  for (const [rel, content] of entries) {
    const abs = resolve(root, rel);
    if (!force && existsSync(abs)) {
      skipped.push(rel);
      continue;
    }
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, 'utf8');
    created.push(rel);
  }
  created.sort();
  skipped.sort();
  return { created, skipped };
}

/** Make a path stable + portable: relative to `cwd` when inside it, `/`-separated. */
function portableRel(path: string, cwd: string): string {
  const abs = resolve(path);
  const rel = relative(cwd, abs);
  const chosen = rel === '' || rel.startsWith('..') || isAbsolute(rel) ? abs : rel;
  return chosen.split('\\').join('/');
}

// --- CLI wiring -------------------------------------------------------------

/** The `new` command handler: maps the CLI context onto {@link runNew}. */
export function newCommand(context: CommandContext): NewEnvelope {
  const options = context.options as { template?: string; machine?: string };
  // `--no-install` is accepted for surface-compatibility (CLI-PROD-NEW-001) but is a
  // no-op: the generated project carries no package.json to install — it targets a
  // globally-installed `zxs`. Nothing to thread through here.
  return runNew({
    name: context.args[0] ?? '',
    cwd: process.cwd(),
    template: options.template,
    machine: options.machine,
  });
}

/** Declare the `new` command's argument + flags (CLI-PROD-NEW-001). */
export function configureNewCommand(command: Command): void {
  command
    .description('Scaffold a fresh ZX Spectrum 48K or Next project')
    .argument('<name>', 'project directory name to create')
    .option('--template <name>', 'starter template (game|platformer|next; default game, or next with --machine zxnext)')
    .option('--machine <machine>', 'machine profile: 48k (default) or zxnext')
    .option('--no-install', 'skip dependency install (no-op for the minimal scaffold)')
    .option('--json', 'emit a single machine-readable JSON envelope');
}

/** The `init` command handler: maps the CLI context onto {@link runInit}. */
export function initCommand(context: CommandContext): InitEnvelope {
  const options = context.options as { force?: boolean; machine?: string };
  return runInit({ cwd: process.cwd(), force: options.force, machine: options.machine });
}

/** Declare the `init` command's flags (CLI-PROD-INIT-001). */
export function configureInitCommand(command: Command): void {
  command
    .description('Scaffold the toolkit contract into an existing directory')
    .option('--force', 'overwrite managed files instead of preserving present ones')
    .option('--machine <machine>', 'machine profile: 48k (default) or zxnext')
    .option('--json', 'emit a single machine-readable JSON envelope');
}

/** The `clean` command handler: maps the CLI context onto {@link runClean}. */
export function cleanCommand(_context: CommandContext): CleanEnvelope {
  return runClean({ cwd: process.cwd() });
}

/** Declare the `clean` command's flags (CLI-PROD-CLEAN-001). */
export function configureCleanCommand(command: Command): void {
  command
    .description('Remove generated artifacts (build/ and .zxs/)')
    .option('--json', 'emit a single machine-readable JSON envelope');
}

// Each handler returns a success Envelope (failures are thrown as a CliError the
// dispatcher renders); these assertions document the registry contract.
const _newCheck: (c: CommandContext) => NewEnvelope = newCommand;
const _initCheck: (c: CommandContext) => InitEnvelope = initCommand;
const _cleanCheck: (c: CommandContext) => CleanEnvelope = cleanCommand;
void _newCheck;
void _initCheck;
void _cleanCheck;
