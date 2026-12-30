// `setup` knowledge-pack + MCP install (Slice 11a) — cli.md CLI-PROD-SETUP-001;
// knowledge-pack.md KP-PROD-PKG-001 / KP-PROD-CONTENT-PLAYBOOK-001. Proves: installs
// the thin MCP snippet (registers `zxs-mcp` under name `zx-vibes`) + the native skill
// (the minimal available playbook) into a temp project; idempotent + non-destructive
// (installed-vs-skipped); merges `.mcp.json`; flags the full pack under `deferred[]`.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runSetup } from '../src/setup/setup.js';
import { runCli } from '../src/cli.js';
import { CliError, ExitCode, type OutputStreams } from '../src/output/envelope.js';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'zxs-setup-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function capture(): { streams: OutputStreams; out: () => string; err: () => string } {
  const o: string[] = [];
  const e: string[] = [];
  return {
    streams: { out: (t) => o.push(t), err: (t) => e.push(t) },
    out: () => o.join(''),
    err: () => e.join(''),
  };
}

async function cliInDir(cwd: string, argv: string[], streams: OutputStreams): Promise<number> {
  const prev = process.cwd();
  process.chdir(cwd);
  try {
    return await runCli(argv, { streams });
  } finally {
    process.chdir(prev);
  }
}

describe('runSetup --agent claude (CLI-PROD-SETUP-001 / KP-PROD-PKG-001)', () => {
  it('installs the MCP snippet + the native skill + the knowledge pack (KP-PROD-PKG-001)', () => {
    const env = runSetup({ agent: 'claude', cwd: dir });
    expect(env.ok).toBe(true);
    expect(env.stage).toBe('setup');
    expect(env.agent).toBe('claude');
    expect(env.mcpServer).toBe('zx-vibes');
    expect(env.installed).toContain('.mcp.json');
    expect(env.installed).toContain('.claude/skills/zx-vibes/SKILL.md');
    // The pack rides inside the skill dir: reference + skills hub + a recipe triple.
    expect(env.installed).toContain('.claude/skills/zx-vibes/skills/INDEX.md');
    expect(env.installed).toContain('.claude/skills/zx-vibes/reference/memory-map.md');
    expect(env.installed).toContain('.claude/skills/zx-vibes/recipes/tile-collision/test.json');
    expect(env.skipped).toEqual([]);
    // Only the examples remain deferred — loud, not silently absent (C5).
    expect(env.deferred).toHaveLength(1);
    expect(env.deferred[0]).toMatch(/examples\//);
    // Claude Code asks before it starts a server from a project .mcp.json (ADR-0031 item 8).
    expect(env.next.some((step) => step.includes('approve a project MCP server'))).toBe(true);

    // The MCP registration is the thin `zxs-mcp` stdio server under name `zx-vibes`.
    const mcp = JSON.parse(readFileSync(join(dir, '.mcp.json'), 'utf8'));
    expect(mcp.mcpServers['zx-vibes']).toEqual({ command: 'zxs-mcp' });

    // The native skill carries the playbook + the pack index.
    const skill = readFileSync(join(dir, '.claude', 'skills', 'zx-vibes', 'SKILL.md'), 'utf8');
    expect(skill).toMatch(/^---/); // YAML front-matter
    expect(skill).toMatch(/name: zx-vibes/);
    expect(skill).toMatch(/never report success without running and looking/i);
    expect(skill).toMatch(/skills\/INDEX\.md/);

    // A generated reference doc landed with its provenance banner intact.
    const ref = readFileSync(
      join(dir, '.claude', 'skills', 'zx-vibes', 'reference', 'memory-map.md'),
      'utf8',
    );
    expect(ref).toMatch(/GENERATED from dna\/domain\/memory-map\.md/);
  });

  it('is idempotent: a second run skips everything it already wrote', () => {
    const first = runSetup({ agent: 'claude', cwd: dir });
    expect(first.installed.length).toBeGreaterThan(0);
    const second = runSetup({ agent: 'claude', cwd: dir });
    expect(second.installed).toEqual([]);
    expect([...second.skipped].sort()).toEqual([...first.installed].sort());
  });

  it('merges into an existing .mcp.json, preserving other servers', () => {
    writeFileSync(
      join(dir, '.mcp.json'),
      JSON.stringify({ mcpServers: { other: { command: 'other-mcp' } } }, null, 2),
      'utf8',
    );
    const env = runSetup({ agent: 'claude', cwd: dir });
    // The pre-existing .mcp.json was MERGED (installed), not skipped.
    expect(env.installed).toContain('.mcp.json');
    const mcp = JSON.parse(readFileSync(join(dir, '.mcp.json'), 'utf8'));
    expect(mcp.mcpServers.other).toEqual({ command: 'other-mcp' }); // preserved
    expect(mcp.mcpServers['zx-vibes']).toEqual({ command: 'zxs-mcp' }); // added
  });

  it('a second merge run is idempotent (zx-vibes already registered → skipped)', () => {
    writeFileSync(
      join(dir, '.mcp.json'),
      JSON.stringify({ mcpServers: { other: { command: 'other-mcp' } } }, null, 2),
      'utf8',
    );
    runSetup({ agent: 'claude', cwd: dir });
    const again = runSetup({ agent: 'claude', cwd: dir });
    expect(again.installed).not.toContain('.mcp.json');
    expect(again.skipped).toContain('.mcp.json');
  });

  it('--force overwrites the managed skill file', () => {
    runSetup({ agent: 'claude', cwd: dir });
    const skillPath = join(dir, '.claude', 'skills', 'zx-vibes', 'SKILL.md');
    writeFileSync(skillPath, 'STALE', 'utf8');
    const env = runSetup({ agent: 'claude', cwd: dir, force: true });
    expect(env.installed).toContain('.claude/skills/zx-vibes/SKILL.md');
    expect(readFileSync(skillPath, 'utf8')).toMatch(/name: zx-vibes/);
  });
});

describe('runSetup --agent codex (CLI-PROD-SETUP-001)', () => {
  it('installs the Codex config (MCP server) + the playbook + the pack into the project', () => {
    const env = runSetup({ agent: 'codex', cwd: dir });
    expect(env.ok).toBe(true);
    expect(env.agent).toBe('codex');
    expect(env.global).toBe(false);
    // Codex reads a project's .codex/config.toml only for a trusted project (ADR-0031 item 8).
    expect(env.next).toContain(
      'trust this project in Codex: it reads .codex/config.toml only for a trusted project (or rerun with --write-global)',
    );
    expect(env.installed).toContain('.codex/config.toml');
    expect(env.installed).toContain('AGENTS.md');
    expect(env.installed).toContain('.codex/zx-vibes/skills/INDEX.md');
    expect(env.installed).toContain('.codex/zx-vibes/reference/memory-map.md');

    const toml = readFileSync(join(dir, '.codex', 'config.toml'), 'utf8');
    expect(toml).toMatch(/\[mcp_servers\.zx-vibes\]/);
    expect(toml).toMatch(/command = "zxs-mcp"/);

    // The project playbook points at the installed pack.
    const agents = readFileSync(join(dir, 'AGENTS.md'), 'utf8');
    expect(agents).toMatch(/\.codex\/zx-vibes\//);
  });

  it('--write-global writes the Codex GLOBAL config under the (injected) home dir', () => {
    const home = mkdtempSync(join(tmpdir(), 'zxs-home-'));
    try {
      const env = runSetup({ agent: 'codex', cwd: dir, writeGlobal: true, home });
      expect(env.global).toBe(true);
      const globalConfig = join(home, '.codex', 'config.toml');
      expect(existsSync(globalConfig)).toBe(true);
      expect(readFileSync(globalConfig, 'utf8')).toMatch(/\[mcp_servers\.zx-vibes\]/);
      // The project config was NOT written when targeting the global config.
      expect(existsSync(join(dir, '.codex', 'config.toml'))).toBe(false);
      // The global config needs no project trust, so the hint is left out.
      expect(env.next.some((step) => step.includes('trusted project'))).toBe(false);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('merges into an existing config.toml instead of skipping or overwriting it', () => {
    const home = mkdtempSync(join(tmpdir(), 'zxs-home-'));
    try {
      const globalConfig = join(home, '.codex', 'config.toml');
      const userConfig = 'model = "o3"\n\n[mcp_servers.other]\ncommand = "other-mcp"\n';
      runSetup({ agent: 'codex', cwd: dir, writeGlobal: true, home }); // creates .codex/
      writeFileSync(globalConfig, userConfig);

      // Without --force: our table is appended; the user's settings survive.
      const merged = runSetup({ agent: 'codex', cwd: dir, writeGlobal: true, home });
      expect(merged.installed).toContain(globalConfig.split('\\').join('/'));
      const afterMerge = readFileSync(globalConfig, 'utf8');
      expect(afterMerge.startsWith(userConfig)).toBe(true);
      expect(afterMerge).toMatch(/\[mcp_servers\.zx-vibes\]\ncommand = "zxs-mcp"/);

      // Idempotent: a second run leaves it alone.
      const again = runSetup({ agent: 'codex', cwd: dir, writeGlobal: true, home });
      expect(again.skipped).toContain(globalConfig.split('\\').join('/'));
      expect(readFileSync(globalConfig, 'utf8')).toBe(afterMerge);

      // --force refreshes only our table; the rest of the file is untouched.
      writeFileSync(globalConfig, afterMerge.replace('command = "zxs-mcp"', 'command = "stale"'));
      runSetup({ agent: 'codex', cwd: dir, writeGlobal: true, home, force: true });
      const afterForce = readFileSync(globalConfig, 'utf8');
      expect(afterForce.startsWith(userConfig)).toBe(true);
      expect(afterForce).toMatch(/\[mcp_servers\.zx-vibes\]\ncommand = "zxs-mcp"/);
      expect(afterForce).not.toContain('stale');
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('leaves a config.toml alone when it already defines zx-vibes inline or dotted', () => {
    const configPath = join(dir, '.codex', 'config.toml');
    runSetup({ agent: 'codex', cwd: dir }); // creates .codex/
    for (const userConfig of [
      '[mcp_servers]\nzx-vibes = { command = "zxs-mcp" }\n',
      'mcp_servers.zx-vibes.command = "zxs-mcp"\n',
    ]) {
      writeFileSync(configPath, userConfig);
      const env = runSetup({ agent: 'codex', cwd: dir });
      // Appending a [mcp_servers.zx-vibes] table here would duplicate the key (invalid TOML).
      expect(env.skipped).toContain('.codex/config.toml');
      expect(readFileSync(configPath, 'utf8')).toBe(userConfig);
    }
  });
});

describe('runSetup --agent omp / oh-my-pi (CLI-PROD-SETUP-001)', () => {
  it('installs .omp/mcp.json + the native skill pack under .omp/skills + the AGENTS.md pointer', () => {
    const env = runSetup({ agent: 'omp', cwd: dir });
    expect(env.ok).toBe(true);
    expect(env.stage).toBe('setup');
    expect(env.agent).toBe('omp');
    expect(env.installed).toContain('.omp/mcp.json');
    expect(env.installed).toContain('.omp/skills/zx-vibes/SKILL.md');
    expect(env.installed).toContain('.omp/skills/zx-vibes/skills/INDEX.md');
    expect(env.installed).toContain('.omp/skills/zx-vibes/reference/memory-map.md');
    expect(env.installed).toContain('AGENTS.md');
    expect(env.skipped).toEqual([]);
    expect(env.next.some((step) => step.includes('oh-my-pi (omp)'))).toBe(true);

    // omp's native MCP config uses { mcpServers: { … } }, same as Claude's.
    const mcp = JSON.parse(readFileSync(join(dir, '.omp', 'mcp.json'), 'utf8'));
    expect(mcp.mcpServers['zx-vibes']).toEqual({ command: 'zxs-mcp' });

    const skill = readFileSync(join(dir, '.omp', 'skills', 'zx-vibes', 'SKILL.md'), 'utf8');
    expect(skill).toMatch(/^---/);
    expect(skill).toMatch(/name: zx-vibes/);
    expect(skill).toMatch(/skills\/INDEX\.md/);
    expect(skill).toMatch(/\.omp\/skills\/zx-vibes\//);

    const agents = readFileSync(join(dir, 'AGENTS.md'), 'utf8');
    expect(agents).toMatch(/\.omp\/skills\/zx-vibes\//);
  });

  it('accepts oh-my-pi aliases and is idempotent', () => {
    const first = runSetup({ agent: 'oh-my-pi', cwd: dir });
    expect(first.agent).toBe('omp');
    const second = runSetup({ agent: 'ohmy-pi', cwd: dir });
    expect(second.agent).toBe('omp');
    expect(second.installed).toEqual([]);
    expect([...second.skipped].sort()).toEqual([...first.installed].sort());
  });

  it('merges into an existing .omp/mcp.json and keeps existing AGENTS.md text', () => {
    mkdirSync(join(dir, '.omp'), { recursive: true });
    writeFileSync(
      join(dir, '.omp', 'mcp.json'),
      JSON.stringify({ mcpServers: { other: { command: 'other-mcp' } } }, null, 2),
      'utf8',
    );
    writeFileSync(join(dir, 'AGENTS.md'), '# Mine\n', 'utf8');
    const env = runSetup({ agent: 'omp', cwd: dir });
    expect(env.installed).toContain('.omp/mcp.json');
    const mcp = JSON.parse(readFileSync(join(dir, '.omp', 'mcp.json'), 'utf8'));
    expect(mcp.mcpServers.other).toEqual({ command: 'other-mcp' });
    expect(mcp.mcpServers['zx-vibes']).toEqual({ command: 'zxs-mcp' });
    const agents = readFileSync(join(dir, 'AGENTS.md'), 'utf8');
    expect(agents.startsWith('# Mine\n')).toBe(true);
    expect(agents).toContain('.omp/skills/zx-vibes/');
  });
});

describe('runSetup — invalid agent (USER_ERROR)', () => {
  it('throws a USER_ERROR for a missing / unknown agent', () => {
    for (const bad of ['', 'cursor', 'vim']) {
      expect(() => runSetup({ agent: bad, cwd: dir })).toThrowError(CliError);
    }
  });
});

describe('zxs setup --agent claude --json — CLI end-to-end', () => {
  it('exits 0 and prints a single JSON envelope', async () => {
    const cap = capture();
    const code = await cliInDir(dir, ['setup', '--agent', 'claude', '--json'], cap.streams);
    expect(code).toBe(ExitCode.OK);
    const lines = cap.out().trim().split('\n');
    expect(lines).toHaveLength(1);
    const env = JSON.parse(lines[0]!);
    expect(env).toMatchObject({ ok: true, stage: 'setup', agent: 'claude', mcpServer: 'zx-vibes' });
    expect(existsSync(join(dir, '.mcp.json'))).toBe(true);
    expect(cap.err()).toBe('');
  });

  it('setup without --agent exits 1 (USER_ERROR)', async () => {
    const cap = capture();
    const code = await cliInDir(dir, ['setup', '--json'], cap.streams);
    expect(code).toBe(ExitCode.USER_ERROR);
    expect(JSON.parse(cap.out().trim())).toMatchObject({ ok: false, stage: 'setup' });
  });
});
