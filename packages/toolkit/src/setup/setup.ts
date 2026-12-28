// `zxs setup` — install the knowledge pack as native agent skills + register the
// thin MCP server (cli.md CLI-PROD-SETUP-001; knowledge-pack.md KP-PROD-PKG-001).
//
// `zxs setup --agent <codex|claude|omp>` installs, into the current project (or, for
// Codex with `--write-global`, the user's global Codex config):
//   - the thin MCP snippet that registers the `zxs-mcp` stdio server under the MCP
//     name `zx-vibes` (mcp-tools.md MCP-PROD-SERVER-001/002) — the bare bin for a
//     global install, `node <path to zxs-mcp.js>` for a project-local one, whose bins
//     a client's PATH lacks (CLI-PROD-SETUP-002, ./mcp-launch.ts), and
//   - the native skills registration carrying the minimal available knowledge — the
//     agent playbook (KP-PROD-CONTENT-PLAYBOOK-001), the same material `new`/`init`
//     emit (shared `PLAYBOOK` from the scaffold service).
//
// The full knowledge pack ships embedded (pack-content.ts, generated from the DNA
// by `pnpm run gen:knowledge-pack` and pinned by check:drift): `reference/` docs
// generated from `dna/domain/` + the product render specs (KP-PROD-SOURCE-REF-001),
// the authored hub-and-spoke `skills/` (KP-PROD-CONTENT-SKILLS-001), and the
// CI-gated `recipes/` (KP-PROD-CONTENT-RECIPES-001, gated by tests/recipes.test.ts).
// The growth-order mandate (KP-PROD-AC-GROW-001: scrolling + collision FIRST) is
// satisfied by the first two recipes. SCOPE FLAG (NOT silent, C5): `examples/`
// (KP-PROD-CONTENT-EXAMPLES-001 — the worked tutorial + the pong-by-agent proof
// artifact) does not exist in this repo yet, so it stays under `deferred[]`.
//
// Idempotent + non-destructive (like `init`): a present managed file is preserved and
// reported under `skipped[]` unless `--force`; the `.mcp.json` registration is merged
// (other MCP servers are left intact). No failure is swallowed (ERR-PROD-NOSILENT-001).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import type { Command } from 'commander';
import { successEnvelope, userError, type SuccessEnvelope } from '../output/envelope.js';
import type { CommandContext } from '../registry.js';
import { PLAYBOOK } from '../scaffold/scaffold.js';
import {
  CODEX_TABLE_HEADER,
  MCP_SERVER_BIN,
  MCP_SERVER_NAME as MCP_NAME,
  formatLaunch,
  mcpLaunchFor,
  readMcpRegistrations,
  runningToolkitRoot,
  stripBom,
  type McpLaunch,
} from './mcp-launch.js';
import { PACK_FILES } from './pack-content.js';

/** The supported agents (CLI-PROD-SETUP-001 `--agent <codex|claude|omp>`). */
export type SetupAgent = 'claude' | 'codex' | 'omp';

/** The MCP server name the snippet registers (mcp-tools.md MCP-PROD-SERVER-001). */
export const MCP_SERVER_NAME = MCP_NAME;
/** The bin that starts the stdio MCP server for a global install (cli.md CLI-PROD-PKG-003). */
export const MCP_SERVER_COMMAND = MCP_SERVER_BIN;
/** The native skill installed by `setup` (Claude Code `/skills`, KP-PROD-PKG-001). */
export const SKILL_NAME = 'zx-vibes';

/**
 * The knowledge-pack content NOT yet generatable from this repo — reported under
 * `deferred[]` so the gap is loud, never a silent absence (knowledge-pack.md C5).
 * reference/, skills/, and recipes/ ship embedded (pack-content.ts); only the
 * examples remain.
 */
export const DEFERRED_PACK_CONTENT: ReadonlyArray<string> = [
  'examples/ — the worked tutorial + pong-by-agent proof (KP-PROD-CONTENT-EXAMPLES-001)',
];

/** The Claude Code project MCP registration body (`.mcp.json`) for a launch. */
function mcpServerEntry(launch: McpLaunch): McpLaunch {
  return launch.args === undefined
    ? { command: launch.command }
    : { command: launch.command, args: [...launch.args] };
}

/** The pack pointer appended to the playbook wherever the pack is installed beside it. */
function packIndexSection(root: string): string {
  return [
    '',
    '## The knowledge pack',
    '',
    `Installed beside this file under \`${root}\`:`,
    '',
    `- \`skills/INDEX.md\` — the hub: per-technique guides (seeing/proving, persistent`,
    '  sessions, hang debugging, IM 1 vs IM 2, collision, scrolling).',
    '- `reference/` — hardware truth generated from the toolkit DNA (memory map, ULA',
    '  timing, opcodes, keyboard, beeper, file formats, …). Trust it over folklore.',
    '- `recipes/` — CI-tested routine + demo + `test.json` triples to copy from.',
    '',
    'Start at `skills/INDEX.md`.',
  ].join('\n');
}

/** The native agent skill file (YAML front-matter + the playbook body + pack index). */
function skillMarkdown(packRoot: string): string {
  return [
    '---',
    `name: ${SKILL_NAME}`,
    'description: >-',
    '  Build, run, see, and prove ZX Spectrum 48K games with the zxs toolkit.',
    '  Never report success without running and looking.',
    '---',
    '',
    PLAYBOOK,
    packIndexSection(packRoot),
  ].join('\n');
}

/** A TOML basic string (JSON's escaping is valid TOML for these values). */
function tomlString(value: string): string {
  return JSON.stringify(value);
}

/** The Codex config snippet (TOML) that registers the MCP server with a launch. */
function codexConfigToml(launch: McpLaunch): string {
  return [
    '# zx-vibes MCP server — registered by `zxs setup --agent codex`.',
    `[mcp_servers.${MCP_SERVER_NAME}]`,
    `command = ${tomlString(launch.command)}`,
    ...(launch.args === undefined ? [] : [`args = [${launch.args.map(tomlString).join(', ')}]`]),
    '',
  ].join('\n');
}

export type SetupEnvelope = SuccessEnvelope<{
  agent: SetupAgent;
  /** The registered MCP server name (`zx-vibes`). */
  mcpServer: string;
  /**
   * The command line this install registers to start the server (CLI-PROD-SETUP-002):
   * `zxs-mcp`, or `node <path to zxs-mcp.js>` for a project-local install.
   */
  mcpCommand: string;
  /** Whether the Codex global config was targeted (`--write-global`). */
  global: boolean;
  /** Paths newly written or merged (portable, sorted). */
  installed: string[];
  /** Paths left untouched because they already existed (portable, sorted). */
  skipped: string[];
  /** The full-pack content not yet installable — the loud follow-up flag. */
  deferred: string[];
  force: boolean;
  next: string[];
}>;

export interface SetupOptions {
  /** `--agent <codex|claude|omp>` (required). */
  agent: string;
  /** The project to install into (defaults to `process.cwd()`). */
  cwd?: string | undefined;
  /** `--force`: overwrite managed files instead of preserving present ones. */
  force?: boolean | undefined;
  /** `--write-global`: write the Codex GLOBAL config (codex only). */
  writeGlobal?: boolean | undefined;
  /** Home dir for the global Codex config (tests redirect it away from the real HOME). */
  home?: string | undefined;
  /**
   * The toolkit package root that decides the MCP launch (default: the running
   * toolkit's). Tests point it into a fake `node_modules` to simulate a local install.
   */
  toolkitRoot?: string | undefined;
}

/** Validate + normalize the `--agent` flag (an unknown / missing agent is a USER_ERROR). */
export function normalizeAgent(value: string | undefined): SetupAgent {
  const name = (value ?? '').trim().toLowerCase();
  if (name === 'claude' || name === 'claude-code') return 'claude';
  if (name === 'codex') return 'codex';
  if (name === 'omp' || name === 'oh-my-pi' || name === 'ohmy-pi') return 'omp';
  throw userError(
    `setup requires --agent <codex|claude|omp>${value ? ` (got "${value}")` : ''}`,
    'setup',
  );
}

/** One managed target: an absolute destination, its content, and the write strategy. */
interface Target {
  abs: string;
  content: string;
  /**
   * `write` = create-if-absent / skip-if-present; `merge-mcp` = merge the MCP entry into
   * `.mcp.json`; `merge-toml` = merge the server table into a Codex `config.toml`;
   * `merge-agents` = write the playbook, or append the pack pointer to an existing one.
   */
  mode: 'write' | 'merge-mcp' | 'merge-toml' | 'merge-agents';
  /** `merge-agents`: the section appended to an existing file that lacks it. */
  appendix?: string;
  /** `merge-agents`: text whose presence means the file already points at the pack. */
  marker?: string;
}

/**
 * Install the knowledge pack + MCP registration for an agent (CLI-PROD-SETUP-001).
 * Returns the `setup` envelope reporting installed vs skipped vs deferred. Always
 * succeeds (ok:true); an invalid `--agent` throws a USER_ERROR before any write.
 */
export function runSetup(options: SetupOptions): SetupEnvelope {
  const agent = normalizeAgent(options.agent);
  const cwd = resolve(options.cwd ?? process.cwd());
  const force = options.force ?? false;
  const writeGlobal = (options.writeGlobal ?? false) && agent === 'codex';
  const home = resolve(options.home ?? homedir());
  // Start the install that runs `setup` (CLI-PROD-SETUP-002). The global Codex config
  // serves every project, so a local install is registered there by absolute path.
  const launch = mcpLaunchFor(cwd, options.toolkitRoot ?? runningToolkitRoot(), undefined, {
    absolute: writeGlobal,
  });

  const targets: Target[] =
    agent === 'claude'
      ? claudeTargets(cwd)
      : agent === 'omp'
        ? ompTargets(cwd)
        : codexTargets(cwd, home, writeGlobal, launch);

  const installed: string[] = [];
  const skipped: string[] = [];
  for (const target of targets) {
    const outcome = applyTarget(target, force, launch);
    const label = portablePath(target.abs, cwd);
    (outcome === 'skipped' ? skipped : installed).push(label);
  }
  installed.sort();
  skipped.sort();

  // Both clients gate a project-level registration: Claude Code asks to approve a server
  // from .mcp.json, and Codex reads .codex/config.toml only for a trusted project.
  const next =
    agent === 'claude'
      ? [
          'zxs verify --json',
          'restart your agent to load the zx-vibes MCP server + skill (Claude Code asks you to approve a project MCP server)',
        ]
      : agent === 'omp'
        ? [
            'zxs verify --json',
            'restart oh-my-pi (omp) to load the zx-vibes MCP server + skill from .omp/',
          ]
        : writeGlobal
          ? ['zxs verify --json', 'restart Codex to load the zx-vibes MCP server']
          : [
              'zxs verify --json',
              'trust this project in Codex: it reads .codex/config.toml only for a trusted project (or rerun with --write-global)',
              'restart Codex to load the zx-vibes MCP server',
            ];
  // A kept registration that starts something else (e.g. the bare `zxs-mcp` an older
  // setup wrote for what is now a local install) is not replaced without --force: say so.
  const stale = readMcpRegistrations(cwd).find(
    (registration) =>
      registration.agent === agent &&
      skipped.includes(registration.file) &&
      (registration.launch === undefined || formatLaunch(registration.launch) !== formatLaunch(launch)),
  );
  if (stale !== undefined) {
    const current = stale.launch === undefined ? 'an unreadable command' : `\`${formatLaunch(stale.launch)}\``;
    next.unshift(
      `zxs setup --agent ${agent} --force  (${stale.file} starts ${MCP_SERVER_NAME} with ${current}; this install needs \`${formatLaunch(launch)}\`)`,
    );
  }

  return successEnvelope('setup', {
    agent,
    mcpServer: MCP_SERVER_NAME,
    mcpCommand: formatLaunch(launch),
    global: writeGlobal,
    installed,
    skipped,
    deferred: [...DEFERRED_PACK_CONTENT],
    force,
    next,
  });
}

/** The embedded pack files as write targets under `root` (KP-PROD-PKG-001). */
function packTargets(root: string): Target[] {
  return PACK_FILES.map((file) => ({
    abs: resolve(root, ...file.path.split('/')),
    content: file.content,
    mode: 'write' as const,
  }));
}

/** The Claude Code target set: `.mcp.json` (merged) + the native skill + the pack. */
function claudeTargets(cwd: string): Target[] {
  const skillRoot = resolve(cwd, '.claude', 'skills', SKILL_NAME);
  return [
    { abs: resolve(cwd, '.mcp.json'), content: '', mode: 'merge-mcp' },
    {
      abs: resolve(skillRoot, 'SKILL.md'),
      content: skillMarkdown(`.claude/skills/${SKILL_NAME}/`),
      mode: 'write',
    },
    // The pack rides inside the skill directory, so the native skill mechanism
    // carries reference/skills/recipes along with SKILL.md (KP-PROD-PKG-001).
    ...packTargets(skillRoot),
  ];
}

/**
 * The oh-my-pi (omp) target set: `.omp/mcp.json` (merged; omp uses the same
 * `{ mcpServers: { … } }` JSON shape as Claude) + the playbook in `AGENTS.md` + the
 * pack as a native skill under `.omp/skills/zx-vibes/` (omp discovers
 * `<project>/.omp/skills/<name>/SKILL.md`). omp reads `AGENTS.md` natively.
 */
function ompTargets(cwd: string): Target[] {
  const skillRoot = resolve(cwd, '.omp', 'skills', SKILL_NAME);
  const packRoot = `.omp/skills/${SKILL_NAME}/`;
  const packSection = packIndexSection(packRoot);
  return [
    { abs: resolve(cwd, '.omp', 'mcp.json'), content: '', mode: 'merge-mcp' },
    { abs: resolve(skillRoot, 'SKILL.md'), content: skillMarkdown(packRoot), mode: 'write' },
    {
      abs: resolve(cwd, 'AGENTS.md'),
      content: PLAYBOOK + packSection + '\n',
      mode: 'merge-agents',
      appendix: packSection,
      marker: packRoot,
    },
    ...packTargets(skillRoot),
  ];
}

/** The Codex target set: the config TOML (project or global) + the playbook + the pack. */
function codexTargets(cwd: string, home: string, writeGlobal: boolean, launch: McpLaunch): Target[] {
  const configAbs = writeGlobal
    ? resolve(home, '.codex', 'config.toml')
    : resolve(cwd, '.codex', 'config.toml');
  const targets: Target[] = [{ abs: configAbs, content: codexConfigToml(launch), mode: 'merge-toml' }];
  // The playbook (the minimal available skill knowledge) always lands in the project,
  // with the pack beside the Codex config and the playbook pointing at it.
  const packRoot = resolve(cwd, '.codex', SKILL_NAME);
  const packSection = packIndexSection(`.codex/${SKILL_NAME}/`);
  targets.push({
    abs: resolve(cwd, 'AGENTS.md'),
    content: PLAYBOOK + packSection + '\n',
    // `zxs new`/`init` already wrote an AGENTS.md (the bare playbook). Skipping it left
    // Codex — whose only entry point is AGENTS.md — unaware of the installed pack.
    mode: 'merge-agents',
    appendix: packSection,
    marker: `.codex/${SKILL_NAME}/`,
  });
  targets.push(...packTargets(packRoot));
  return targets;
}

/** Apply one target; returns whether it was `installed` (written/merged) or `skipped`. */
function applyTarget(target: Target, force: boolean, launch: McpLaunch): 'installed' | 'skipped' {
  if (target.mode === 'merge-mcp') return mergeMcpRegistration(target.abs, force, launch);
  if (target.mode === 'merge-toml') return mergeCodexToml(target.abs, target.content, force);
  if (target.mode === 'merge-agents') return mergeAgentsPlaybook(target, force);
  if (!force && existsSync(target.abs)) return 'skipped';
  writeFileTo(target.abs, target.content);
  return 'installed';
}

/**
 * Make the project `AGENTS.md` point at the installed pack without discarding what is
 * there: an absent file gets the full playbook; a file that already names the pack root
 * is `skipped`; any other file (the playbook `zxs new`/`init` wrote, or the user's own)
 * keeps its text and gets the pack section appended. `--force` rewrites it whole.
 */
function mergeAgentsPlaybook(target: Target, force: boolean): 'installed' | 'skipped' {
  if (force || !existsSync(target.abs)) {
    writeFileTo(target.abs, target.content);
    return 'installed';
  }
  const text = readFileSync(target.abs, 'utf8');
  if (target.marker !== undefined && text.includes(target.marker)) return 'skipped';
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const separator = text.length === 0 || text.endsWith('\n') ? '' : eol;
  const appendix = (target.appendix ?? '').split('\n').join(eol);
  writeFileSync(target.abs, `${text}${separator}${appendix}${eol}`, 'utf8');
  return 'installed';
}

/** `zx-vibes` used as a TOML key (`zx-vibes = …`, `zx-vibes.command = …`), bare or quoted. */
const CODEX_SERVER_KEY = new RegExp(
  `(?:^|[\\s.{,])(?:${MCP_SERVER_NAME}|"${MCP_SERVER_NAME}")\\s*[.=]`,
  'm',
);

/** One TOML line without its `#` comment (a `#` inside a quoted string is kept). */
function withoutTomlComment(line: string): string {
  let quote: string | undefined;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (quote !== undefined) {
      if (ch === '\\' && quote === '"') i += 1;
      else if (ch === quote) quote = undefined;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '#') {
      return line.slice(0, i);
    }
  }
  return line;
}

/**
 * Register the `zx-vibes` server in a Codex `config.toml` without rewriting the file:
 * the rest of it is the user's (a global `~/.codex/config.toml` holds the model, profiles
 * and other MCP servers, which `--force` used to wipe). An absent file is created; a file
 * without our table gets it appended; a file that already has it is `skipped`, unless
 * `--force`, which replaces only that table's body (up to the next `[` header).
 */
function mergeCodexToml(abs: string, snippet: string, force: boolean): 'installed' | 'skipped' {
  if (!existsSync(abs)) {
    writeFileTo(abs, snippet);
    return 'installed';
  }
  const text = readFileSync(abs, 'utf8');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => CODEX_TABLE_HEADER.test(line));
  if (start === -1) {
    // Already defined another way (`zx-vibes = { … }` inside `[mcp_servers]`, or dotted
    // `mcp_servers.zx-vibes.command = …`): appending our table would duplicate the key
    // and make the TOML invalid, so leave the file alone. Comments do not define anything:
    // a commented-out `# mcp_servers.zx-vibes.command = …` used to count, and the server
    // was then never registered (with or without `--force`).
    if (lines.some((line) => CODEX_SERVER_KEY.test(withoutTomlComment(line)))) return 'skipped';
    const separator = text.length === 0 || text.endsWith('\n') ? '' : eol;
    writeFileSync(abs, `${text}${separator}${eol}${snippet.split('\n').join(eol)}`, 'utf8');
    return 'installed';
  }
  if (!force) return 'skipped';
  const snippetLines = snippet.split('\n');
  const body = snippetLines.slice(snippetLines.findIndex((line) => CODEX_TABLE_HEADER.test(line)) + 1);
  let end = start + 1;
  while (end < lines.length && !/^\s*\[/.test(lines[end]!)) end += 1;
  lines.splice(start + 1, end - start - 1, ...body);
  writeFileSync(abs, lines.join(eol), 'utf8');
  return 'installed';
}

/**
 * Merge the `zx-vibes` MCP server into an `.mcp.json` (Claude Code project config),
 * preserving any other servers. Idempotent: an already-registered server is `skipped`
 * unless `--force`, which refreshes only that entry.
 *
 * A file that exists but is not a JSON object is never written, not even with `--force`:
 * it may hold other servers (a trailing comma is enough to make it unparseable), and
 * `--force` used to replace it with a file that registered `zx-vibes` alone. It is a
 * USER_ERROR that names the file instead, raised before anything else is installed.
 * A leading UTF-8 byte order mark is not a parse error.
 */
function mergeMcpRegistration(abs: string, force: boolean, launch: McpLaunch): 'installed' | 'skipped' {
  const fresh = { mcpServers: { [MCP_SERVER_NAME]: mcpServerEntry(launch) } };
  if (!existsSync(abs)) {
    writeFileTo(abs, `${JSON.stringify(fresh, null, 2)}\n`);
    return 'installed';
  }
  let parsed: Record<string, unknown> | null = null;
  let reason = 'its top level is not a JSON object';
  try {
    const raw = JSON.parse(stripBom(readFileSync(abs, 'utf8'))) as unknown;
    if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
      parsed = raw as Record<string, unknown>;
    }
  } catch (error) {
    reason = error instanceof Error ? error.message : String(error);
  }
  if (parsed === null) {
    throw userError(
      `Cannot register the ${MCP_SERVER_NAME} MCP server: ${abs} is not a JSON object (${reason}). ` +
        'Fix the file by hand or remove it, then run setup again; setup does not overwrite a file it cannot read.',
      'setup',
    );
  }
  const serversValue = parsed.mcpServers;
  const servers =
    serversValue !== null && typeof serversValue === 'object' && !Array.isArray(serversValue)
      ? (serversValue as Record<string, unknown>)
      : {};
  if (MCP_SERVER_NAME in servers && !force) return 'skipped';
  servers[MCP_SERVER_NAME] = mcpServerEntry(launch);
  parsed.mcpServers = servers;
  writeFileTo(abs, `${JSON.stringify(parsed, null, 2)}\n`);
  return 'installed';
}

/** Write a file, creating parent directories as needed. */
function writeFileTo(abs: string, content: string): void {
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content, 'utf8');
}

/** Make a path stable + portable: relative to `cwd` when inside it, `/`-separated. */
function portablePath(path: string, cwd: string): string {
  const abs = resolve(path);
  const rel = relative(cwd, abs);
  const chosen = rel === '' || rel.startsWith('..') || isAbsolute(rel) ? abs : rel;
  return chosen.split('\\').join('/');
}

// --- CLI wiring -------------------------------------------------------------

/** The `setup` command handler: maps the CLI context onto {@link runSetup}. */
export function setupCommand(context: CommandContext): SetupEnvelope {
  const options = context.options as {
    agent?: string;
    force?: boolean;
    writeGlobal?: boolean;
  };
  return runSetup({
    agent: options.agent ?? '',
    cwd: process.cwd(),
    force: options.force,
    writeGlobal: options.writeGlobal,
  });
}

/** Declare the `setup` command's flags (CLI-PROD-SETUP-001). */
export function configureSetupCommand(command: Command): void {
  command
    .description('Install the knowledge pack as native agent skills + register the MCP server')
    .option('--agent <name>', 'target agent: codex | claude | omp')
    .option('--write-global', 'write the Codex GLOBAL config (codex only)')
    .option('--force', 'overwrite managed files instead of preserving present ones')
    .option('--json', 'emit a single machine-readable JSON envelope');
}

// `setupCommand` returns a success Envelope (an invalid agent throws a CliError the
// dispatcher renders); this assertion documents the registry contract.
const _setupCheck: (c: CommandContext) => SetupEnvelope = setupCommand;
void _setupCheck;
