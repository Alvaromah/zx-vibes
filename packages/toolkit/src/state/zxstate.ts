// The `.zxstate` session format — the CLI↔MCP interop contract (Slice 7b).
//
// `.zxstate` is the opt-in persistent session: the machine snapshot plus the
// debug stores (breakpoints/watchpoints), shared by `zxs state` (CLI) and the
// future `zxs-mcp` session (Slice 10). The CONTRACT is interop, not bytes:
//   - file-formats.md FF-ZXSTATE-001 + cli.md CLI-PROD-FREE-002: the on-disk byte
//     layout is **Incidental** (implementer's choice) UNLESS a consumer pins it,
//     in which case the path is to author `dna/product/zxstate-format.md`. No
//     conformance fixture pins it today (checked `dna/conformance/formats/` — only
//     z80/scr/tap/tzx round-trips), so this format is a clean-room DESIGN.
//   - mcp-tools.md MCP-PROD-RULE-INTEROP-001 / MCP-PROD-AC-INTEROP-001: a `.zxstate`
//     saved by one surface MUST be loadable by the other, and round-trip.
//
// DESIGN — a self-describing JSON envelope wrapping the core `.z80` snapshot:
//   {
//     emulatorId: "zx-vibes",          // who wrote it (interop guard)
//     format: "zxstate",
//     version: 1,                       // envelope schema version
//     machine: {
//       z80: "<base64 of writeZ80({registers,memory,border})>",
//       halted: false,                  // NOT carried by .z80 — preserved here
//       memptr: 0,                      // the WZ register, likewise not in .z80
//       clock: 0,                       // frame T-state 0..69887 (optional; absent ⇒ 0)
//       eiDelay: 0                      // 1 = an EI just ran (optional; absent ⇒ 0)
//     },
//     debug: { breakpoints: [...], watchpoints: [...] }   // ride-along debug stores
//   }
// The machine snapshot reuses the machine's OWN `.z80` codec (writeZ80/readZ80), so
// registers + 64 KB memory + border round-trip through a format MCP can reconstruct
// identically, and `state export --z80` can hand the very same bytes to a `.z80`.
// `clock` and `eiDelay` keep a session that stopped mid-frame (a breakpoint, a step)
// on the same interrupt schedule when it resumes: without them the resumed machine
// restarted the frame at T-state 0 and took its next interrupt at a different point,
// and an `EI` just before the save no longer delayed that interrupt by one
// instruction. They were added inside envelope version 1 as optional fields — older
// files load with both at 0 (the previous behaviour) and older builds ignore them.
//
// If conformance later pins the `.zxstate` bytes, author `dna/product/zxstate-format.md`
// and conform — this is a flagged W4 follow-up, NOT a silent choice (see the package
// README "The .zxstate session format").

import {
  createMachine,
  createNextMachine,
  NEXT_PAGE_SIZE,
  NEXT_RAM_PAGES,
  readZ80,
  writeZ80,
  type Machine,
  type NextMachine,
} from '@zx-vibes/machine';
import { FRAME_T_STATES } from '@zx-vibes/ula';
import { userError } from '../output/envelope.js';
import { DEFAULT_BORDER } from '../runtime/io-device.js';
import { loadRom, ROM_SIZE } from '../runtime/rom.js';
import { z80SnapshotProblem } from '../runtime/z80-check.js';
import type { DebugStore } from './debug-store.js';
import { emptyDebugStore, normalizeDebugStore } from './debug-store.js';

/** The emulator that authored a `.zxstate` (the interop identity, MCP-PROD-RULE-INTEROP-001). */
export const ZXSTATE_EMULATOR_ID = 'zx-vibes';
/** The envelope tag — distinguishes a `.zxstate` from any other JSON. */
export const ZXSTATE_FORMAT = 'zxstate';
/** The envelope schema version for the 48K `.z80`-wrapped session. */
export const ZXSTATE_VERSION = 1;
/** The envelope schema version for a ZX Spectrum Next session (profile/nextRegs/sparse RAM). */
export const ZXSTATE_VERSION_NEXT = 2;
/** Highest clock value a Next v2 session can carry (28 MHz frame = 69888 * 8). */
const NEXT_MAX_CLOCK = 69888 * 8 - 1;

/** A fully-reconstructed persistent session: the live machine + its provenance + debug stores. */
export interface SessionState {
  machine: Machine;
  /** The border colour (0–7) — round-trips through the inner `.z80` snapshot. */
  border: number;
  /** The breakpoints/watchpoints that rode along with the snapshot. */
  debug: DebugStore;
}

/** The on-disk `.zxstate` JSON envelope (the Incidental byte layout — see FF-ZXSTATE-001). */
interface ZxStateEnvelope {
  emulatorId: string;
  format: string;
  version: number;
  machine: {
    profile?: '48k' | 'zxnext';
    z80?: string;
    registers?: Record<string, number>;
    nextRegs?: string;
    ramPages?: { page: number; data: string }[];
    border?: number;
    /** M3 Next video state (palette RAM, palette indices, clip windows). */
    video?: {
      palettes: string;
      paletteIndex?: number;
      palettePending?: boolean;
      paletteFirst?: number;
      paletteLast8?: number;
      paletteLastSecond?: number;
      clips?: { x1: number; x2: number; y1: number; y2: number; index: number }[];
      /** M4 sprites: attributes (640 B), patterns (16 KiB), upload indices and status. */
      sprites?: {
        attributes: string;
        patterns: string;
        nextRegIndex?: number;
        portSpriteIndex?: number;
        portAttrByte?: number;
        portPatternSlot?: number;
        portPatternHalf?: number;
        portPatternByte?: number;
        status?: number;
      };
      /** M4 copper: 2 KiB instruction memory and execution state. */
      copper?: {
        memory: string;
        addr?: number;
        mode?: number;
        cpc?: number;
        pendingHigh?: number;
        time?: number;
      };
      videoDots?: number;
      lineOffset?: number;
      lineOffsetPending?: number;
      timexInterruptDisable?: boolean;
    };
    /** M5 audio state: AY/TurboSound chips, DACs, beeper bits (optional). */
    audio?: unknown;
    /** M5 DMA state (optional). */
    dma?: unknown;
    /** Port 0x123B / 0x7FFD alias state (optional). */
    l2Port?: number;
    l2Config?: number;
    l2Offset?: number;
    port7ffd?: number;
    halted: boolean;
    memptr?: number;
    /** The frame T-state (0..frameTStates-1); optional, absent in pre-2026-11 files. */
    clock?: number;
    /** 1 while an `EI` holds off the next interrupt for one instruction; optional. */
    eiDelay?: number;
  };
  debug: DebugStore;
}

/** An optional integer envelope field: absent ⇒ 0; present but malformed ⇒ a USER_ERROR. */
function restoreAudioEnvelope(raw: unknown, audio: NextMachine["audio"], label: string): void {
  if (!raw || typeof raw !== "object") {
    throw userError(`Corrupt ${label} session file: machine.audio is invalid`, "state");
  }
  const obj = raw as Record<string, any>;
  const ay = obj.ay;
  if (!ay || typeof ay !== "object" || !Array.isArray(ay.chips) || ay.chips.length !== 3) {
    throw userError(`Corrupt ${label} session file: machine.audio.ay.chips must contain 3 chips`, "state");
  }
  for (let i = 0; i < 3; i += 1) {
    const src = ay.chips[i];
    const dst = audio.ay.chips[i]!;
    if (!src || typeof src !== "object") {
      throw userError(`Corrupt ${label} session file: machine.audio.ay.chips[${i}] is invalid`, "state");
    }
    decodeOptionalBlob(src.regs, dst.regs, `audio.ay.chips[${i}].regs`, label);
    dst.addr = optionalMachineInt(src.addr, 0x1f, `audio.ay.chips[${i}].addr`, label);
    if (!Array.isArray(src.toneCount) || src.toneCount.length !== 3) {
      throw userError(`Corrupt ${label} session file: audio.ay.chips[${i}].toneCount must have 3 entries`, "state");
    }
    for (let k = 0; k < 3; k += 1) dst.toneCount[k] = Number(src.toneCount[k]) | 0;
    if (!Array.isArray(src.toneOutput) || src.toneOutput.length !== 3) {
      throw userError(`Corrupt ${label} session file: audio.ay.chips[${i}].toneOutput must have 3 entries`, "state");
    }
    for (let k = 0; k < 3; k += 1) dst.toneOutput[k] = Number(src.toneOutput[k]) & 1;
    for (const field of ["noiseDiv", "noiseCount", "noiseLfsr", "noiseOutput", "envCount", "envLevel", "envDir"] as const) {
      if (typeof src[field] !== "number" || !Number.isFinite(src[field])) {
        throw userError(`Corrupt ${label} session file: audio.ay.chips[${i}].${field} is invalid`, "state");
      }
      dst[field] = src[field];
    }
    dst.envHolding = Boolean(src.envHolding);
    dst.envStarted = Boolean(src.envStarted);
  }
  audio.ay.selected = optionalMachineInt(ay.selected, 3, "audio.ay.selected", label);
  if (!Array.isArray(ay.pans) || ay.pans.length !== 3) {
    throw userError(`Corrupt ${label} session file: audio.ay.pans must have 3 entries`, "state");
  }
  audio.ay.pans = [
    optionalMachineInt(ay.pans[0], 3, "audio.ay.pans[0]", label),
    optionalMachineInt(ay.pans[1], 3, "audio.ay.pans[1]", label),
    optionalMachineInt(ay.pans[2], 3, "audio.ay.pans[2]", label),
  ];
  if (typeof ay.ticks !== "number" || !Number.isFinite(ay.ticks) || ay.ticks < 0) {
    throw userError(`Corrupt ${label} session file: audio.ay.ticks is invalid`, "state");
  }
  audio.ay.ticks = ay.ticks;
  if (!obj.dac || typeof obj.dac !== "object") {
    throw userError(`Corrupt ${label} session file: machine.audio.dac is invalid`, "state");
  }
  decodeOptionalBlob(obj.dac.channels, audio.dac.channels, "audio.dac.channels", label);
  audio.beepBits = optionalMachineInt(obj.beepBits, 0x18, "audio.beepBits", label);
  if (typeof obj.lastMaster !== "number" || !Number.isFinite(obj.lastMaster) || obj.lastMaster < 0) {
    throw userError(`Corrupt ${label} session file: audio.lastMaster is invalid`, "state");
  }
  audio.lastMaster = obj.lastMaster;
}

function restoreDmaEnvelope(raw: unknown, dma: NextMachine["dma"], label: string): void {
  if (!raw || typeof raw !== "object") {
    throw userError(`Corrupt ${label} session file: machine.dma is invalid`, "state");
  }
  restoreDmaFields(raw as Record<string, any>, dma, label);
}

function restoreDmaFields(raw: Record<string, any>, dma: NextMachine["dma"], label: string): void {
  for (const field of ["directionAtoB", "portAIsIO", "portBIsIO", "autoRestart", "ceWait", "pendingReadMask", "active", "statusEndOfBlock", "statusAtLeastOne", "zilogMode"] as const) {
    if (raw[field] !== undefined) dma[field] = Boolean(raw[field]);
  }
  const byteFields = ["portAMode", "portBMode", "prescaler", "timingA", "timingB", "readMask"] as const;
  for (const field of byteFields) {
    if (raw[field] !== undefined) dma[field] = optionalMachineInt(raw[field], 0xff, `dma.${field}`, label);
  }
  const wordFields = ["portAStart", "portBStart", "blockLength", "addrA", "addrB", "transferred"] as const;
  for (const field of wordFields) {
    if (raw[field] !== undefined) dma[field] = optionalMachineInt(raw[field], 0xffff, `dma.${field}`, label);
  }
  if (raw.mode !== undefined) dma.mode = optionalMachineInt(raw.mode, 3, "dma.mode", label);
  if (raw.readIndex !== undefined) dma.readIndex = optionalMachineInt(raw.readIndex, 0xff, "dma.readIndex", label);
  if (Array.isArray(raw.readSeq)) dma.readSeq = raw.readSeq.map((v: unknown) => String(v));
  if (Array.isArray(raw.pending)) dma.pending = raw.pending.map((v: unknown) => String(v));
  for (const field of ["nextTransferMaster", "periodMaster"] as const) {
    if (raw[field] !== undefined) {
      if (typeof raw[field] !== "number" || !Number.isFinite(raw[field]) || raw[field] < 0) {
        throw userError(`Corrupt ${label} session file: dma.${field} is invalid`, "state");
      }
      dma[field] = raw[field];
    }
  }
}

function decodeOptionalBlob(value: unknown, target: Uint8Array, field: string, label: string): void {
  if (value === undefined) return;
  if (typeof value !== 'string') {
    throw userError(`Corrupt ${label} session file: machine.${field} must be a base64 string`, 'state');
  }
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length !== target.length) {
    throw userError(
      `Corrupt ${label} session file: machine.${field} must decode to ${target.length} bytes, got ${bytes.length}`,
      'state',
    );
  }
  target.set(bytes);
}

function optionalMachineInt(value: unknown, max: number, field: string, label: string): number {
  if (value === undefined) return 0;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) {
    throw userError(
      `Corrupt ${label} session file: machine.${field} must be an integer 0–${max}, got ${JSON.stringify(value)}`,
      'state',
    );
  }
  return value;
}

/**
 * Serialize a session to the `.zxstate` JSON text. The machine snapshot is the
 * core `.z80` codec output (registers + 64 KB + border), base64-wrapped; `halted`
 * and `memptr` (which `.z80` does not carry) ride in the envelope, as do the debug
 * stores. Deterministic for a fixed machine + debug store (no timestamps).
 */
export function serializeZxState(state: SessionState): string {
  if (state.machine.profile === 'zxnext') {
    const next = state.machine as unknown as NextMachine;
    const ramPages: { page: number; data: string }[] = [];
    for (let page = 0; page < NEXT_RAM_PAGES; page += 1) {
      const data = next.ram.subarray(page * NEXT_PAGE_SIZE, (page + 1) * NEXT_PAGE_SIZE);
      if (data.some((byte) => byte !== 0)) {
        ramPages.push({ page, data: Buffer.from(data).toString('base64') });
      }
    }
    const paletteBytes = Buffer.alloc(next.video.palettes.length * 2);
    for (let i = 0; i < next.video.palettes.length; i += 1) {
      paletteBytes.writeUInt16LE(next.video.palettes[i]!, i * 2);
    }
    const envelope: ZxStateEnvelope = {
      emulatorId: ZXSTATE_EMULATOR_ID,
      format: ZXSTATE_FORMAT,
      version: ZXSTATE_VERSION_NEXT,
      machine: {
        profile: 'zxnext',
        registers: { ...state.machine.registers },
        nextRegs: Buffer.from(next.nextRegs).toString('base64'),
        ramPages,
        border: state.border & 0x07,
        video: {
          palettes: paletteBytes.toString('base64'),
          paletteIndex: next.video.paletteIndex,
          palettePending: Boolean(next.video.palettePending),
          paletteFirst: next.video.paletteFirst,
          paletteLast8: next.video.paletteLast8,
          paletteLastSecond: next.video.paletteLastSecond,
          clips: next.video.clips.map((clip) => ({
            x1: clip.x1,
            x2: clip.x2,
            y1: clip.y1,
            y2: clip.y2,
            index: clip.index,
          })),
          sprites: {
            attributes: Buffer.from(next.video.sprites.attributes).toString('base64'),
            patterns: Buffer.from(next.video.sprites.patterns).toString('base64'),
            nextRegIndex: next.video.sprites.nextRegIndex,
            portSpriteIndex: next.video.sprites.portSpriteIndex,
            portAttrByte: next.video.sprites.portAttrByte,
            portPatternSlot: next.video.sprites.portPatternSlot,
            portPatternHalf: next.video.sprites.portPatternHalf,
            portPatternByte: next.video.sprites.portPatternByte,
            status: next.video.sprites.status,
          },
          copper: {
            memory: Buffer.from(next.video.copper.memory).toString('base64'),
            addr: next.video.copper.addr,
            mode: next.video.copper.mode,
            cpc: next.video.copper.cpc,
            pendingHigh: next.video.copper.pendingHigh,
            time: next.video.copper.time,
          },
          videoDots: next.video.videoDots,
          lineOffset: next.video.lineOffset,
          lineOffsetPending: next.video.lineOffsetPending,
          timexInterruptDisable: Boolean(next.video.timexInterruptDisable),
        },
        audio: {
          ay: {
            chips: next.audio.ay.chips.map((chip) => ({
              regs: Buffer.from(chip.regs).toString('base64'),
              addr: chip.addr,
              toneCount: Array.from(chip.toneCount),
              toneOutput: Array.from(chip.toneOutput),
              noiseDiv: chip.noiseDiv,
              noiseCount: chip.noiseCount,
              noiseLfsr: chip.noiseLfsr,
              noiseOutput: chip.noiseOutput,
              envCount: chip.envCount,
              envLevel: chip.envLevel,
              envDir: chip.envDir,
              envHolding: chip.envHolding,
              envStarted: chip.envStarted,
            })),
            selected: next.audio.ay.selected,
            pans: [...next.audio.ay.pans],
            ticks: next.audio.ay.ticks,
          },
          dac: {
            channels: Buffer.from(next.audio.dac.channels).toString('base64'),
          },
          beepBits: next.audio.beepBits,
          lastMaster: next.audio.lastMaster,
        },
        dma: {
          directionAtoB: next.dma.directionAtoB,
          portAIsIO: next.dma.portAIsIO,
          portBIsIO: next.dma.portBIsIO,
          portAMode: next.dma.portAMode,
          portBMode: next.dma.portBMode,
          portAStart: next.dma.portAStart,
          portBStart: next.dma.portBStart,
          blockLength: next.dma.blockLength,
          mode: next.dma.mode,
          autoRestart: next.dma.autoRestart,
          ceWait: next.dma.ceWait,
          prescaler: next.dma.prescaler,
          timingA: next.dma.timingA,
          timingB: next.dma.timingB,
          readMask: next.dma.readMask,
          readSeq: [...next.dma.readSeq],
          readIndex: next.dma.readIndex,
          pendingReadMask: next.dma.pendingReadMask,
          pending: [...next.dma.pending],
          addrA: next.dma.addrA,
          addrB: next.dma.addrB,
          transferred: next.dma.transferred,
          active: next.dma.active,
          statusEndOfBlock: next.dma.statusEndOfBlock,
          statusAtLeastOne: next.dma.statusAtLeastOne,
          nextTransferMaster: next.dma.nextTransferMaster,
          periodMaster: next.dma.periodMaster,
          zilogMode: next.dma.zilogMode,
        },
        l2Port: next.l2Port,
        l2Config: next.l2Config,
        l2Offset: next.l2Offset,
        port7ffd: next.port7ffd,
        halted: Boolean(state.machine.halted),
        clock: state.machine.clock,
        eiDelay: state.machine.eiDelay > 0 ? 1 : 0,
      },
      debug: normalizeDebugStore(state.debug),
    };
    return `${JSON.stringify(envelope, null, 2)}\n`;
  }
  const snapshot = writeZ80({
    registers: state.machine.registers,
    memory: state.machine.memory,
    border: state.border & 0x07,
  });
  const envelope: ZxStateEnvelope = {
    emulatorId: ZXSTATE_EMULATOR_ID,
    format: ZXSTATE_FORMAT,
    version: ZXSTATE_VERSION,
    machine: {
      z80: Buffer.from(snapshot).toString('base64'),
      halted: Boolean(state.machine.halted),
      memptr: (state.machine.registers.memptr ?? 0) & 0xffff,
      clock: state.machine.clock,
      eiDelay: state.machine.eiDelay > 0 ? 1 : 0,
    },
    debug: normalizeDebugStore(state.debug),
  };
  return `${JSON.stringify(envelope, null, 2)}\n`;
}

/**
 * Parse `.zxstate` JSON text back into a live session (the inverse of
 * {@link serializeZxState}). Reconstructs the machine from the inner `.z80`
 * snapshot, then restores `halted`/`memptr` and the debug stores. A wrong
 * `format`/`emulatorId` or malformed body is a USER_ERROR — never a silent
 * mis-load (ERR-PROD-NOSILENT-001).
 */
export function deserializeZxState(text: string, label = '.zxstate'): SessionState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw userError(`Invalid ${label} session file: not JSON (${reason})`, 'state');
  }
  if (parsed === null || typeof parsed !== 'object') {
    throw userError(`Invalid ${label} session file: expected a JSON object`, 'state');
  }
  const env = parsed as Partial<ZxStateEnvelope>;
  if (env.format !== ZXSTATE_FORMAT) {
    throw userError(
      `Not a ${ZXSTATE_FORMAT} session file (${label}): format is ${JSON.stringify(env.format)}`,
      'state',
    );
  }
  if (env.emulatorId !== ZXSTATE_EMULATOR_ID) {
    throw userError(
      `${label} was written by a different emulator (${JSON.stringify(env.emulatorId)}); ` +
        `this build reads only "${ZXSTATE_EMULATOR_ID}" sessions`,
      'state',
    );
  }
  // A version this build does not know, or a body whose snapshot is not a loadable
  // `.z80`, must fail loud rather than resume a zeroed machine (ERR-PROD-EMU-001).
  if (env.version !== ZXSTATE_VERSION && env.version !== ZXSTATE_VERSION_NEXT) {
    throw userError(
      `Unsupported ${label} session version ${JSON.stringify(env.version)}; ` +
        `this build reads versions ${ZXSTATE_VERSION} and ${ZXSTATE_VERSION_NEXT}`,
      'state',
    );
  }
  if (env.version === ZXSTATE_VERSION_NEXT) {
    return deserializeNextZxState(env, label);
  }
  if (!env.machine || typeof env.machine.z80 !== 'string') {
    throw userError(`Invalid ${label} session file: missing machine snapshot`, 'state');
  }

  const inner = Buffer.from(env.machine.z80, 'base64');
  const problem = z80SnapshotProblem(inner);
  if (problem !== undefined) {
    throw userError(`Corrupt ${label} session file: its machine snapshot is invalid (${problem})`, 'state');
  }
  const clock = optionalMachineInt(env.machine.clock, FRAME_T_STATES - 1, 'clock', label);
  const eiDelay = optionalMachineInt(env.machine.eiDelay, 1, 'eiDelay', label);
  const snapshot = readZ80(inner);
  // The `.z80` format snapshots only the three RAM pages (0x4000–0xFFFF); the fixed
  // 48K ROM (0x0000–0x3FFF) is IMPLIED, not stored. Re-map it on load — the standard
  // snapshot-load semantics — so a resumed session can still call ROM routines.
  snapshot.memory.set(loadRom().subarray(0, ROM_SIZE), 0x0000);
  const machine = createMachine({
    registers: snapshot.registers,
    memory: snapshot.memory,
    clock,
    romWriteProtect: true, // MACHINE-ROM-READONLY-001, as for a fresh boot
  });
  machine.halted = Boolean(env.machine.halted);
  machine.registers.memptr = (env.machine.memptr ?? 0) & 0xffff;
  machine.eiDelay = eiDelay;

  return {
    machine,
    border: snapshot.border ?? DEFAULT_BORDER,
    debug: env.debug ? normalizeDebugStore(env.debug) : emptyDebugStore(),
  };
}

/** Reconstruct a v2 (Next) session: registers, NextRegs/MMU, sparse 8 KiB RAM pages. */
function deserializeNextZxState(env: Partial<ZxStateEnvelope>, label: string): SessionState {
  const machine = env.machine;
  if (!machine || machine.profile !== 'zxnext') {
    throw userError(
      `Invalid ${label} session file: version ${ZXSTATE_VERSION_NEXT} requires machine.profile "zxnext"`,
      'state',
    );
  }
  if (!machine.registers || typeof machine.registers !== 'object' || Array.isArray(machine.registers)) {
    throw userError(`Invalid ${label} session file: machine.registers must be an object`, 'state');
  }
  const registers: Record<string, number> = {};
  for (const [name, value] of Object.entries(machine.registers)) {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 0xffff) {
      throw userError(
        `Invalid ${label} session file: machine.registers.${name} must be an integer 0..65535`,
        'state',
      );
    }
    registers[name] = value;
  }
  if (typeof machine.nextRegs !== 'string') {
    throw userError(`Invalid ${label} session file: missing machine.nextRegs`, 'state');
  }
  const nextRegs = Buffer.from(machine.nextRegs, 'base64');
  if (nextRegs.length !== 256) {
    throw userError(
      `Corrupt ${label} session file: machine.nextRegs must decode to 256 bytes, got ${nextRegs.length}`,
      'state',
    );
  }
  const clock = optionalMachineInt(machine.clock, NEXT_MAX_CLOCK, 'clock', label);
  const eiDelay = optionalMachineInt(machine.eiDelay, 1, 'eiDelay', label);
  const border = optionalMachineInt(machine.border, 7, 'border', label);
  const l2Port = optionalMachineInt(machine.l2Port, 0xff, 'l2Port', label);
  const l2Config = optionalMachineInt(
    machine.l2Config ?? l2Port,
    0xff,
    'l2Config',
    label,
  );
  const l2Offset = optionalMachineInt(machine.l2Offset, 0x07, 'l2Offset', label);
  const port7ffd = optionalMachineInt(machine.port7ffd, 0xff, 'port7ffd', label);
  const next = createNextMachine({ registers, nextRegs, clock });
  if (machine.video !== undefined) {
    const v = machine.video;
    if (!v || typeof v !== 'object' || typeof v.palettes !== 'string') {
      throw userError(`Corrupt ${label} session file: machine.video.palettes must be a base64 string`, 'state');
    }
    const paletteBytes = Buffer.from(v.palettes, 'base64');
    if (paletteBytes.length !== next.video.palettes.length * 2) {
      throw userError(
        `Corrupt ${label} session file: machine.video.palettes must decode to ${next.video.palettes.length * 2} bytes, got ${paletteBytes.length}`,
        'state',
      );
    }
    for (let i = 0; i < next.video.palettes.length; i += 1) {
      next.video.palettes[i] = paletteBytes.readUInt16LE(i * 2);
    }
    next.video.paletteIndex = optionalMachineInt(v.paletteIndex, 0xff, 'video.paletteIndex', label);
    next.video.paletteFirst = optionalMachineInt(v.paletteFirst, 0xff, 'video.paletteFirst', label);
    next.video.paletteLast8 = optionalMachineInt(v.paletteLast8, 0xff, 'video.paletteLast8', label);
    next.video.paletteLastSecond = optionalMachineInt(
      v.paletteLastSecond,
      0xff,
      'video.paletteLastSecond',
      label,
    );
    next.video.palettePending = Boolean(v.palettePending);
    if (v.clips !== undefined) {
      if (!Array.isArray(v.clips) || v.clips.length !== 4) {
        throw userError(`Corrupt ${label} session file: machine.video.clips must be an array of 4 windows`, 'state');
      }
      for (let i = 0; i < 4; i += 1) {
        const clip = v.clips[i];
        if (!clip || typeof clip !== 'object') {
          throw userError(`Corrupt ${label} session file: machine.video.clips[${i}] is invalid`, 'state');
        }
        for (const field of ['x1', 'x2', 'y1', 'y2'] as const) {
          if (typeof clip[field] !== 'number' || !Number.isInteger(clip[field]) || clip[field] < 0 || clip[field] > 255) {
            throw userError(`Corrupt ${label} session file: machine.video.clips[${i}].${field} must be 0..255`, 'state');
          }
          next.video.clips[i]![field] = clip[field];
        }
        if (typeof clip.index !== 'number' || !Number.isInteger(clip.index) || clip.index < 0 || clip.index > 3) {
          throw userError(`Corrupt ${label} session file: machine.video.clips[${i}].index must be 0..3`, 'state');
        }
        next.video.clips[i]!.index = clip.index;
      }
    }
    decodeOptionalBlob(v.sprites?.attributes, next.video.sprites.attributes, 'video.sprites.attributes', label);
    decodeOptionalBlob(v.sprites?.patterns, next.video.sprites.patterns, 'video.sprites.patterns', label);
    if (v.sprites) {
      next.video.sprites.nextRegIndex = optionalMachineInt(v.sprites.nextRegIndex, 0x7f, 'video.sprites.nextRegIndex', label);
      next.video.sprites.portSpriteIndex = optionalMachineInt(v.sprites.portSpriteIndex, 0x7f, 'video.sprites.portSpriteIndex', label);
      next.video.sprites.portAttrByte = optionalMachineInt(v.sprites.portAttrByte, 0x04, 'video.sprites.portAttrByte', label);
      next.video.sprites.portPatternSlot = optionalMachineInt(v.sprites.portPatternSlot, 0x3f, 'video.sprites.portPatternSlot', label);
      next.video.sprites.portPatternHalf = optionalMachineInt(v.sprites.portPatternHalf, 1, 'video.sprites.portPatternHalf', label);
      next.video.sprites.portPatternByte = optionalMachineInt(v.sprites.portPatternByte, 0xff, 'video.sprites.portPatternByte', label);
      next.video.sprites.status = optionalMachineInt(v.sprites.status, 0x03, 'video.sprites.status', label);
    }
    decodeOptionalBlob(v.copper?.memory, next.video.copper.memory, 'video.copper.memory', label);
    if (v.copper) {
      next.video.copper.addr = optionalMachineInt(v.copper.addr, 0x7ff, 'video.copper.addr', label);
      next.video.copper.mode = optionalMachineInt(v.copper.mode, 0x03, 'video.copper.mode', label);
      next.video.copper.cpc = optionalMachineInt(v.copper.cpc, 0x3ff, 'video.copper.cpc', label);
      next.video.copper.pendingHigh = optionalMachineInt(v.copper.pendingHigh, 0xff, 'video.copper.pendingHigh', label);
      if (v.copper.time !== undefined && (typeof v.copper.time !== 'number' || !Number.isFinite(v.copper.time) || v.copper.time < 0)) {
        throw userError(`Corrupt ${label} session file: machine.video.copper.time must be a non-negative number`, 'state');
      }
      if (v.copper.time !== undefined) next.video.copper.time = v.copper.time;
    }
    if (v.videoDots !== undefined) {
      if (typeof v.videoDots !== 'number' || !Number.isFinite(v.videoDots) || v.videoDots < 0) {
        throw userError(`Corrupt ${label} session file: machine.video.videoDots must be a non-negative number`, 'state');
      }
      next.video.videoDots = v.videoDots;
    }
    next.video.lineOffset = optionalMachineInt(v.lineOffset, 0xff, 'video.lineOffset', label);
    next.video.lineOffsetPending = optionalMachineInt(v.lineOffsetPending, 0xff, 'video.lineOffsetPending', label);
    next.video.timexInterruptDisable = Boolean(v.timexInterruptDisable);
  }
  if (machine.audio !== undefined) restoreAudioEnvelope(machine.audio, next.audio, label);
  if (machine.dma !== undefined) restoreDmaEnvelope(machine.dma, next.dma, label);
  next.l2Port = l2Port;
  next.l2Config = l2Config;
  next.l2Offset = l2Offset;
  next.port7ffd = port7ffd;
  const seenPages = new Set<number>();
  const pages = Array.isArray(machine.ramPages) ? machine.ramPages : [];
  for (const entry of pages) {
    if (
      !entry ||
      typeof entry !== 'object' ||
      !Number.isInteger(entry.page) ||
      entry.page < 0 ||
      entry.page >= NEXT_RAM_PAGES ||
      typeof entry.data !== 'string'
    ) {
      throw userError(
        `Corrupt ${label} session file: ramPages entries must be { page: 0..${NEXT_RAM_PAGES - 1}, data }`,
        'state',
      );
    }
    if (seenPages.has(entry.page)) {
      throw userError(`Corrupt ${label} session file: duplicate ramPages entry for page ${entry.page}`, 'state');
    }
    seenPages.add(entry.page);
    const data = Buffer.from(entry.data, 'base64');
    if (data.length !== NEXT_PAGE_SIZE) {
      throw userError(
        `Corrupt ${label} session file: ramPages page ${entry.page} must decode to ${NEXT_PAGE_SIZE} bytes, got ${data.length}`,
        'state',
      );
    }
    next.writePage(entry.page, data);
  }
  next.border = machine.border === undefined ? 0 : border;
  next.halted = Boolean(machine.halted);
  next.eiDelay = eiDelay;
  return {
    machine: next as unknown as Machine,
    border: machine.border === undefined ? 0 : border,
    debug: env.debug ? normalizeDebugStore(env.debug) : emptyDebugStore(),
  };
}
