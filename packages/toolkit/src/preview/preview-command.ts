// `preview` command — cli.md CLI-PROD-PREVIEW-001/002, CLI-PROD-RULE-PREVIEW-PORT-001,
// CLI-PROD-RULE-PREVIEW-OWN-001, CLI-PROD-FREE-002; toolkit-runtime.md RT-PROD-PREVIEW-001..005.
//
// One verb, three modes (CLI-PROD-PREVIEW-002): default serves the built project, `--blank`
// a clean 48K boot screen, `<file>` a `.z80`/`.tap`/`.tzx` image. Plus the lifecycle flags
// `--detach`/`--list`/`--stop` over the `.zxs/preview-server.json` record (with the per-server
// ownership token), the `--watch` SSE live-reload, and `--port`/`--strict-port`. The
// in-browser emulation is the human-review handoff; this command only manages the server +
// its lifecycle (the gated surface). `--detached-child` is the Incidental internal flag
// (CLI-PROD-FREE-002) the detached child runs.

import { spawn, type ChildProcess } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Command } from 'commander';
import { successEnvelope, userError, type Envelope } from '../output/envelope.js';
import type { CommandContext } from '../registry.js';
import { parseNumber } from '../util/address.js';
import {
  newToken,
  pingServer,
  previewLogPath,
  readPreviewRecord,
  removePreviewRecord,
  stopServer,
  writePreviewRecord,
  PREVIEW_OWNER,
  type PreviewRecord,
} from './lifecycle.js';
import { resolvePreviewProgram, type PreviewProgram } from './program.js';
import { createPreviewServer, DEFAULT_PREVIEW_PORT, type PreviewServer } from './server.js';
import { projectWatchPaths } from './deps.js';

/** How long `--detach` waits for the child to record itself and answer its ping. */
const DETACH_READY_TIMEOUT_MS = 12000;
/** How much of the child's log a `--detach` failure quotes. */
const LOG_TAIL_CHARS = 2000;

interface PreviewCliOptions {
  blank?: boolean;
  machine?: string;
  port?: string;
  strictPort?: boolean;
  watch?: boolean;
  detach?: boolean;
  list?: boolean;
  stop?: boolean;
  detachedChild?: boolean;
}

/** Parameters the command shares with its lower-level helpers (already parsed). */
export interface PreviewParams {
  cwd: string;
  blank: boolean;
  machine?: string | undefined;
  file: string | undefined;
  port: number;
  strictPort: boolean;
  watch: boolean;
}

/** Parse a `--port` value to a valid TCP port (1..65535), defaulting when absent. */
function parsePort(input: string | undefined): number {
  if (input === undefined) return DEFAULT_PREVIEW_PORT;
  const value = parseNumber(input);
  if (value === undefined || !Number.isInteger(value) || value < 1 || value > 65535) {
    throw userError(`preview: invalid --port "${input}" (expected 1..65535)`, 'preview');
  }
  return value;
}

/** Parse the CLI context into preview parameters. */
function readParams(context: CommandContext): PreviewParams {
  const options = context.options as PreviewCliOptions;
  return {
    cwd: process.cwd(),
    blank: Boolean(options.blank),
    machine: options.machine,
    file: context.args[0],
    port: parsePort(options.port),
    strictPort: Boolean(options.strictPort),
    watch: Boolean(options.watch),
  };
}

/**
 * The `preview` command handler (CLI-PROD-PREVIEW-002). Dispatches the lifecycle verbs
 * (`--list`/`--stop`/the detached child) and the serve modes (`--detach` vs foreground).
 */
export async function previewCommand(context: CommandContext): Promise<Envelope> {
  const options = context.options as PreviewCliOptions;

  if (options.list) return runPreviewList(process.cwd());
  if (options.stop) return runPreviewStop(process.cwd());

  const params = readParams(context);
  if (options.detachedChild) return runDetachedChild(params);
  if (options.detach) return runPreviewDetach(params);
  return runPreviewForeground(params);
}

// --- list / stop -----------------------------------------------------------

/** `preview --list`: report the recorded detached server and whether it is live (RT-PROD-PREVIEW-003). */
export async function runPreviewList(cwd: string): Promise<Envelope> {
  const record = readPreviewRecord(cwd);
  if (!record) {
    return successEnvelope('preview', { action: 'list', running: false, server: null });
  }
  const running = await pingServer(record.url);
  return successEnvelope('preview', {
    action: 'list',
    running,
    server: { pid: record.pid, port: record.port, url: record.url, owner: record.owner },
  });
}

/**
 * `preview --stop`: stop the recorded server, proving ownership with its recorded token
 * (RT-PROD-PREVIEW-004 / CLI-PROD-RULE-PREVIEW-OWN-001). A missing record or a foreign token
 * is a USER_ERROR (exit 1); a stale record (server already gone) is cleared and reported.
 */
export async function runPreviewStop(cwd: string): Promise<Envelope> {
  const record = readPreviewRecord(cwd);
  if (!record) {
    throw userError('preview --stop: no recorded preview server to stop (.zxs/preview-server.json absent).', 'preview');
  }
  const outcome = await stopServer(record.url, record.token);
  if (outcome === 'foreign') {
    throw userError(
      `preview --stop: the server at ${record.url} rejected the recorded ownership token ` +
        '(a foreign server holds that port). Not stopping it.',
      'preview',
    );
  }
  if (outcome === 'unreachable') {
    // The recorded server is not answering — a stale record. Clear it; nothing to stop.
    removePreviewRecord(cwd);
    return successEnvelope('preview', {
      action: 'stop',
      stopped: false,
      port: record.port,
      note: 'recorded server was not running; cleared the stale record',
    });
  }
  removePreviewRecord(cwd);
  return successEnvelope('preview', { action: 'stop', stopped: true, port: record.port, url: record.url });
}

// --- serve modes -----------------------------------------------------------

/** Build the server options for a serve mode (shared by foreground + detached child). */
async function startServer(params: PreviewParams, token: string, onStop: (() => void) | undefined): Promise<{
  server: PreviewServer;
  program: PreviewProgram;
}> {
  const program = resolvePreviewProgram({
    cwd: params.cwd,
    blank: params.blank,
    machine: params.machine,
    file: params.file,
  });
  const watchPaths = params.watch ? watchPathsFor(params) : undefined;
  const watching = watchPaths !== undefined && watchPaths.length > 0;
  const rebuild = watching
    ? (): PreviewProgram =>
        resolvePreviewProgram({
          cwd: params.cwd,
          blank: params.blank,
          machine: params.machine,
          file: params.file,
        })
    : undefined;
  const server = await createPreviewServer({
    program,
    port: params.port,
    strictPort: params.strictPort,
    token,
    ...(watching ? { watchPaths, refreshWatchPaths: () => watchPathsFor(params) } : {}),
    ...(rebuild ? { rebuild } : {}),
    ...(onStop ? { onStop } : {}),
  });
  return { server, program };
}

/**
 * `preview` (foreground): serve until interrupted. Prints a readiness notice to stderr (the
 * blocking dev-server convention; the JSON channel stays clean) and blocks on SIGINT/SIGTERM,
 * then returns the stop envelope. Not part of the gated surface (the gate uses `--detach`).
 */
async function runPreviewForeground(params: PreviewParams): Promise<Envelope> {
  const token = newToken();
  // Start FIRST (and await): a `.sna`/build/port failure rejects here and the dispatcher
  // renders it as a clean `{ ok:false, stage:"preview", error }` envelope — not an
  // unhandled rejection (ERR-PROD-NOSILENT-001).
  const { server } = await startServer(params, token, undefined);
  process.stderr.write(`preview: serving at ${server.url} (Ctrl-C to stop)\n`);
  // Then block until interrupted (the dev-server convention).
  await new Promise<void>((resolveBlock) => {
    const shutdown = (): void => {
      void server.close().then(() => resolveBlock());
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  });
  return successEnvelope('preview', { action: 'served', port: server.port });
}

/**
 * `--detached-child` (Incidental internal, CLI-PROD-FREE-002): the detached child process.
 * Starts the server, records `{ pid, port, url, token, owner }` (RT-PROD-PREVIEW-003), and
 * keeps running (never resolves) until a token-verified `/control/stop` removes the record and
 * exits. Its stdout is ignored by the parent, so it prints nothing.
 */
async function runDetachedChild(params: PreviewParams): Promise<Envelope> {
  const token = newToken();
  const onStop = (): void => {
    removePreviewRecord(params.cwd);
    process.exit(0);
  };
  const { server } = await startServer(params, token, onStop);
  const record: PreviewRecord = {
    pid: process.pid,
    port: server.port,
    url: server.url,
    token,
    owner: PREVIEW_OWNER,
    startedAt: new Date().toISOString(),
  };
  writePreviewRecord(params.cwd, record);
  // Also clean up on a direct kill of the child.
  const cleanup = (): void => {
    removePreviewRecord(params.cwd);
    process.exit(0);
  };
  process.once('SIGINT', cleanup);
  process.once('SIGTERM', cleanup);
  // Keep the child alive; the server's listening handle holds the event loop open.
  return new Promise<Envelope>(() => {
    /* never resolves — the child serves until stopped */
  });
}

/**
 * `preview --detach`: spawn a detached child that runs the server, wait for it to record
 * `.zxs/preview-server.json` (RT-PROD-PREVIEW-003) and answer its control endpoint, then print
 * the record and exit — leaving the server running.
 *
 * - A server this project already recorded, and that still answers as a zx-vibes preview
 *   server, is reported as running (with its URL) instead of starting a second one that
 *   would overwrite — and so orphan — its record.
 * - The program is resolved (built) HERE first, so a build error or a bad file fails at
 *   once with the real message rather than after a timeout.
 * - The child's stdout/stderr go to `.zxs/preview-server.log`; if the child exits before it
 *   is ready, the wait stops and the error quotes that log.
 */
export async function runPreviewDetach(params: PreviewParams): Promise<Envelope> {
  const existing = readPreviewRecord(params.cwd);
  if (existing && (await pingServer(existing.url))) {
    return successEnvelope('preview', {
      action: 'detach',
      detached: true,
      alreadyRunning: true,
      pid: existing.pid,
      port: existing.port,
      url: existing.url,
      owner: existing.owner,
      note: `a preview server for this project is already running at ${existing.url}; ` +
        '`zxs preview --stop` stops it',
    });
  }

  // Fail fast with the real error (build diagnostics, a corrupt file, an unsupported type).
  resolvePreviewProgram({
    cwd: params.cwd,
    blank: params.blank,
    machine: params.machine,
    file: params.file,
  });

  const bin = findCliBin();
  const childArgs = [bin, 'preview', '--detached-child', '--port', String(params.port)];
  if (params.blank) childArgs.push('--blank');
  if (params.machine !== undefined) childArgs.push('--machine', params.machine);
  if (params.strictPort) childArgs.push('--strict-port');
  if (params.watch) childArgs.push('--watch');
  if (params.file !== undefined) childArgs.push(params.file);

  const logPath = previewLogPath(params.cwd);
  mkdirSync(dirname(logPath), { recursive: true });
  const logFd = openSync(logPath, 'w');
  let child: ChildProcess;
  try {
    child = spawn(process.execPath, childArgs, {
      cwd: params.cwd,
      detached: true,
      stdio: ['ignore', logFd, logFd],
      windowsHide: true,
    });
  } finally {
    closeSync(logFd); // the child holds its own handle
  }
  child.unref();

  const outcome = await waitForChildReady(params.cwd, child, DETACH_READY_TIMEOUT_MS);
  if (outcome.kind === 'ready') {
    const record = outcome.record;
    return successEnvelope('preview', {
      action: 'detach',
      detached: true,
      pid: record.pid,
      port: record.port,
      url: record.url,
      owner: record.owner,
    });
  }
  const log = logTail(logPath);
  if (outcome.kind === 'exited') {
    throw userError(
      `preview --detach: the detached server exited (${outcome.reason}) before it was ready` +
        (log ? `:\n${log}` : ` (no output; see ${logPath})`),
      'preview',
    );
  }
  try {
    if (child.pid) process.kill(child.pid);
  } catch {
    /* best effort */
  }
  throw userError(
    'preview --detach: the detached server did not report ready in time ' +
      `(no live .zxs/preview-server.json after ${DETACH_READY_TIMEOUT_MS / 1000} s)` +
      (log ? `. Its output:\n${log}` : `. See ${logPath}.`),
    'preview',
  );
}

type ChildOutcome =
  | { kind: 'ready'; record: PreviewRecord }
  | { kind: 'exited'; reason: string }
  | { kind: 'timeout' };

/**
 * Poll for the detached child's record (matching its pid) + a live server, up to
 * `timeoutMs` — or until the child exits, whichever comes first.
 */
async function waitForChildReady(cwd: string, child: ChildProcess, timeoutMs: number): Promise<ChildOutcome> {
  let exited: string | undefined;
  let wake: (() => void) | undefined;
  const onExit = (code: number | null, signal: NodeJS.Signals | null): void => {
    exited = signal ? `signal ${signal}` : `exit code ${code ?? 'unknown'}`;
    wake?.();
  };
  // A spawn failure is reported as 'error' (and may never 'exit'); the listener stays
  // attached so a late error can never surface as an unhandled event.
  child.on('error', (error: Error) => {
    exited ??= `could not start: ${error.message}`;
    wake?.();
  });
  child.once('exit', onExit);
  try {
    const deadline = Date.now() + timeoutMs;
    const childPid = child.pid ?? -1;
    while (Date.now() < deadline) {
      const record = readPreviewRecord(cwd);
      if (record && (childPid < 0 || record.pid === childPid) && (await pingServer(record.url))) {
        return { kind: 'ready', record };
      }
      if (exited !== undefined) return { kind: 'exited', reason: exited };
      await new Promise<void>((resolveWait) => {
        const timer = setTimeout(resolveWait, 150);
        wake = () => {
          clearTimeout(timer);
          resolveWait();
        };
      });
      wake = undefined;
    }
    return exited !== undefined ? { kind: 'exited', reason: exited } : { kind: 'timeout' };
  } finally {
    child.removeListener('exit', onExit);
  }
}

/** The last part of the detached child's log ('' when absent or empty). */
function logTail(path: string): string {
  try {
    const text = readFileSync(path, 'utf8').trim();
    return text.length > LOG_TAIL_CHARS ? `…${text.slice(-LOG_TAIL_CHARS)}` : text;
  } catch {
    return '';
  }
}

// --- helpers ---------------------------------------------------------------

/**
 * The source files `--watch` polls for the current mode (RT-PROD-PREVIEW-005): the
 * served file, nothing for a blank screen, or the project build's dependency set
 * (./deps.ts — config, entry, INCLUDEs wherever they live, INCBIN data).
 */
function watchPathsFor(params: PreviewParams): string[] {
  if (params.file !== undefined) {
    return [resolve(params.cwd, params.file)];
  }
  if (params.blank) return []; // nothing to rebuild for a blank boot screen
  return projectWatchPaths(params.cwd);
}

/** Locate the `zxs` CLI bin (`bin/zxs.js`) by walking up from this module (built or src). */
function findCliBin(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i += 1) {
    const candidate = join(dir, 'bin', 'zxs.js');
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw userError('preview --detach: could not locate the zxs CLI bin to spawn the detached server.', 'preview');
}

/** Declare the `preview` command's modes + flags (CLI-PROD-PREVIEW-002). */
export function configurePreviewCommand(command: Command): void {
  command
    .description('Build + serve the project in the bundled core player (the human-review handoff)')
    .argument('[file]', 'serve a .z80 snapshot or a .tap/.tzx tape image (legacy `play` mode)')
    .option('--blank', 'serve a clean boot screen (48K, or Next with --machine zxnext)')
    .option('--machine <machine>', 'machine profile: 48k (default) or zxnext')
    .option('--port <n>', `HTTP port (default ${DEFAULT_PREVIEW_PORT})`)
    .option('--strict-port', 'fail instead of falling back when the port is busy')
    .option('--watch', 'poll the source and live-reload the player on a change (SSE)')
    .option('--detach', 'run the server in a detached background process')
    .option('--list', 'report the recorded detached preview server')
    .option('--stop', 'stop the recorded detached preview server (ownership-token verified)')
    .option('--detached-child', 'internal: the detached server worker (do not use directly)')
    .option('--json', 'emit a single machine-readable JSON envelope');
}

// `previewCommand` returns an `Envelope` (async). This assertion documents the contract.
const _envelopeCheck: (c: CommandContext) => Promise<Envelope> = previewCommand;
void _envelopeCheck;
