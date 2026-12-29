// Ambient typings for the ESM dependency `@zx-vibes/machine`.
//
// The machine core ships `.d.mts` declarations generated from its JSDoc, but this
// ambient module takes precedence over them inside the toolkit (TypeScript checks
// ambient modules first), so the toolkit compiles against THIS surface, not the
// shipped one. It types only what the toolkit consumes, more strictly than the
// generated declarations. Authored from the machine package's PUBLIC exports
// (`src/index.mjs`, `src/machine.mjs`), a legitimate dependency under the
// clean-room seal.
declare module '@zx-vibes/machine' {
  /** The Z80 register file as the machine models it (8-bit halves, all keys present). */
  export type MachineRegisters = Record<string, number> & {
    pc: number;
    sp: number;
    a: number;
    f: number;
  };

  export interface MachineIo {
    read(port: number): number;
    write(port: number, value: number): void;
  }

  export interface StepResult {
    tStates: number;
    contention: number;
    halted: boolean;
  }

  export interface FrameResult {
    tStates: number;
    accepted: number;
  }

  export interface MachineOptions {
    registers?: Record<string, number>;
    memory?: Uint8Array | Record<string, ArrayLike<number>>;
    io?: MachineIo;
    clock?: number;
    exactContention?: boolean;
    /** Ignore writes to 0x0000-0x3FFF, as the 48K ROM does (MACHINE-ROM-READONLY-001). */
    romWriteProtect?: boolean;
  }

  export class Machine {
    constructor(options?: MachineOptions);
    /** Machine profile tag (ADR-0033/ADR-0034). */
    profile: '48k' | 'zxnext';
    /** Video-frame length in CPU T-states (48K: 69888; Next scales with turbo). */
    readonly frameTStates: number;
    registers: MachineRegisters;
    memory: Uint8Array;
    io: MachineIo;
    clock: number;
    halted: boolean;
    /**
     * Post-EI one-instruction interrupt-inhibit countdown (MACHINE-INT-EI-DELAY-001).
     * Public so an instruction-granular driver can mirror the frame loop's interrupt
     * sampling (the run service's observed loop, RT-PROD-RUN-002).
     */
    eiDelay: number;
    tStatesTotal: number;
    frames: number;
    /** Whether writes to the ROM area are ignored (MACHINE-ROM-READONLY-001). */
    romWriteProtect: boolean;
    /** The first writable address: 0x4000 when the ROM is write-protected, else 0. */
    romTop(): number;
    reset(): this;
    stepInstruction(): StepResult;
    runFrame(options?: { dataBus?: number }): FrameResult;
  }

  export function createMachine(options?: MachineOptions): Machine;

  export const RESET_REGISTERS: Readonly<Record<string, number>>;

  // --- ZX Spectrum Next machine profile (next/next.mjs, ADR-0034) -----------
  export interface NextMachineOptions {
    registers?: Record<string, number>;
    io?: MachineIo;
    clock?: number;
    ram?: Uint8Array;
    rom?: Uint8Array;
    nextRegs?: Uint8Array | ArrayLike<number>;
  }
  /** Next profile with the same 64 KiB `memory` contract plus 2 MiB RAM/NextRegs. */
  export class NextMachine extends Machine {
    constructor(options?: NextMachineOptions);
    profile: 'zxnext';
    ram: Uint8Array;
    rom: Uint8Array;
    nextRegs: Uint8Array;
    video: {
      palettes: Uint16Array;
      paletteIndex: number;
      palettePending: boolean;
      paletteFirst: number;
      paletteLast8: number;
      paletteLastSecond: number;
      clips: { x1: number; x2: number; y1: number; y2: number; index: number }[];
      sprites: {
        attributes: Uint8Array;
        patterns: Uint8Array;
        nextRegIndex: number;
        portSpriteIndex: number;
        portAttrByte: number;
        portPatternSlot: number;
        portPatternHalf: number;
        portPatternByte: number;
        status: number;
      };
      copper: {
        memory: Uint8Array;
        addr: number;
        mode: number;
        cpc: number;
        pendingHigh: number;
        time: number;
        running: boolean;
      };
      videoDots: number;
      lineOffset: number;
      lineOffsetPending: number;
      timexInterruptDisable: boolean;
      rasterLines: {
        valid: boolean;
        nextRegs: Uint8Array;
        palettes: Uint16Array;
        spriteAttributes: Uint8Array;
        clips: Uint8Array;
        border: number;
      }[] | null;
    };
    audio: {
      ay: {
        chips: {
          regs: Uint8Array;
          addr: number;
          toneCount: Int32Array;
          toneOutput: Uint8Array;
          noiseDiv: number;
          noiseCount: number;
          noiseLfsr: number;
          noiseOutput: number;
          envCount: number;
          envLevel: number;
          envDir: number;
          envHolding: boolean;
          envStarted: boolean;
        }[];
        selected: number;
        pans: [number, number, number];
        ticks: number;
      };
      dac: { channels: Uint8Array };
      beepBits: number;
      lastMaster: number;
      events: {
        master: number;
        type: string;
        value?: number;
        port?: number;
        reg?: number;
        bits?: number;
      }[];
      recording: boolean;
      capture: unknown;
      captureStartMaster: number;
      overrideMaster: number | null;
    };
    dma: {
      directionAtoB: boolean;
      portAIsIO: boolean;
      portBIsIO: boolean;
      portAMode: number;
      portBMode: number;
      portAStart: number;
      portBStart: number;
      blockLength: number;
      mode: number;
      autoRestart: boolean;
      ceWait: boolean;
      prescaler: number;
      timingA: number;
      timingB: number;
      readMask: number;
      readSeq: string[];
      readIndex: number;
      pendingReadMask: boolean;
      pending: string[];
      addrA: number;
      addrB: number;
      transferred: number;
      active: boolean;
      statusEndOfBlock: boolean;
      statusAtLeastOne: boolean;
      nextTransferMaster: number;
      periodMaster: number;
      zilogMode: boolean;
      transferring: boolean;
    };
    border: number;
    l2Port: number;
    l2Config: number;
    l2Offset: number;
    port7ffd: number;
    selectedReg: number;
    readonly frameTStates: number;
    cpuMultiplier(): number;
    cpuClockHz(): number;
    isInterruptActive(t: number): boolean;
    advanceVideo(tStates: number): void;
    readNextReg(reg: number): number;
    writeNextReg(reg: number, value: number): void;
    loadBank(bank: number, bytes: Uint8Array): number;
    bankBytes(bank: number): Uint8Array;
    readPage(page: number, offset?: number): number;
    writePage(page: number, bytes: Uint8Array, offset?: number): number;
  }
  export function createNextMachine(options?: NextMachineOptions): NextMachine;
  export const NEXT_RESET_REGISTERS: Readonly<Record<string, number>>;
  export const NEXT_BASE_FRAME_T_STATES: number;
  export const NEXT_CPU_CLOCK_HZ: number;
  export const NEXT_BANK_COUNT: number;
  export const NEXT_PAGE_SIZE: number;
  export const NEXT_RAM_PAGES: number;
  export const NEXT_BACKING_PAGES: number;
  export const NEXT_RAM_SIZE: number;
  export const NEXT_ROM_PAGE: number;
  export const NEXT_ROM_SIZE: number;
  export const NEXT_MMU_RESET: readonly number[];

  // --- .nex V1.0-V1.2 image codec (nex-format.mjs, ADR-0034) ----------------
  export interface NexRequiredCore {
    major: number;
    minor: number;
    subminor: number;
  }
  export interface NexHeader {
    version: string;
    ramRequired: 0 | 1;
    border: number;
    sp: number;
    pc: number;
    numExtraFiles: number;
    loadScreenFlags: number;
    loadBar: number;
    loadBarColour: number;
    loadDelay: number;
    startDelay: number;
    preserveNextRegs: boolean;
    requiredCore: NexRequiredCore;
    hiresColour: number;
    entryBank: number;
    fileHandleAddr: number;
  }
  export interface NexBank {
    bank: number;
    data: Uint8Array;
  }
  export interface NexImage {
    header: NexHeader;
    banks: NexBank[];
    palette?: Uint8Array;
    screens?: { kind: string; data: Uint8Array }[];
  }
  export interface WriteNexImage {
    banks: { bank: number; data: Uint8Array | number[] }[];
    pc: number;
    sp?: number;
    border?: number;
    ramRequired?: 0 | 1;
    entryBank?: number;
    preserveNextRegs?: boolean;
    requiredCore?: NexRequiredCore;
    loadScreenFlags?: number;
  }
  export interface NextRgbaImage {
    width: number;
    height: number;
    data: Uint8Array;
  }
  export interface Layer2PixelSample {
    colour: number;
    priority: boolean;
  }
  export interface TilemapPixelSample {
    colour: number;
    aboveUla: boolean;
  }
  export interface ResolvedSprite {
    relative: boolean;
    visible: boolean;
    x: number;
    y: number;
    paletteOffset: number;
    xmirror: number;
    ymirror: number;
    rotate: number;
    xscale: number;
    yscale: number;
    h4: boolean;
    n6: number;
    patternSlot: number;
    anchorT: number;
  }
  export interface SpritePixelSample {
    colour: number;
    index: number;
  }
  export const NEXT_FRAME_WIDTH: number;
  export const NEXT_FRAME_HEIGHT: number;
  export const NEXT_FRAME_SIZE: number;
  export function renderNextFrame(machine: NextMachine, options?: { frame?: number }): NextRgbaImage;
  export function nextBorderRgb(machine: NextMachine, colour?: number): [number, number, number];
  export function applyNexLoaderDefaults(machine: NextMachine): void;
  export function readUlaImage(machine: NextMachine): Uint8Array;
  export function ulaScreenBank(nextRegs: Uint8Array): number;
  export function sampleLayer2Pixel(machine: NextMachine, globalX: number, globalY: number, half?: number): Layer2PixelSample | null;
  export function sampleTilemapPixel(machine: NextMachine, globalX: number, globalY: number, half?: number): TilemapPixelSample | null;
  export function tilemapEnabled(nextRegs: Uint8Array): boolean;
  export function readTilemapMemory(machine: NextMachine, bank7: boolean, offset: number): number;
  export function renderUlaPixel(machine: NextMachine, x: number, y: number, frame?: number, half?: number, ignoreDisable?: boolean): number | null;
  export function sampleLoresPixel(machine: NextMachine, x: number, y: number): number | null;
  export function resolveSprites(machine: NextMachine): (ResolvedSprite | null)[];
  export function sampleResolvedSprite(machine: NextMachine, d: ResolvedSprite | null, gx: number, gy: number): number;
  export function spritesOnLine(resolved: (ResolvedSprite | null)[], gy: number): number[];
  export function sampleSpritesPixel(
    machine: NextMachine,
    gx: number,
    gy: number,
    options?: { resolved?: (ResolvedSprite | null)[]; active?: number[]; trackStatus?: boolean },
  ): SpritePixelSample | null;
  export function readSpriteAttribute(sprites: NextMachine['video']['sprites'], index: number, byteIndex: number): number;
  export function writeSpriteAttribute(sprites: NextMachine['video']['sprites'], index: number, byteIndex: number, value: number): void;
  export function readSpriteStatus(sprites: NextMachine['video']['sprites']): number;
  export function readCopperReg(copper: NextMachine['video']['copper'], reg: number): number | undefined;
  export function copperWaitTime(video: { videoDots: number; lineOffset: number }, lineValue: number, h: number, atDots?: number): number;
  export function activeVideoLine(machine: NextMachine): number;
  export function rasterPosition(video: { videoDots: number; lineOffset: number }, videoDots?: number): { frameIndex: number; frameLine: number; dot: number; lineNumber: number };
  export function lineInterruptWindowActive(machine: NextMachine, t: number, multiplier: number): boolean;
  export interface NextAudioLevels {
    left: number;
    right: number;
    ear: number;
    mic: number;
    ay: { left: number; right: number };
    dac: { left: number; right: number };
    pi: number;
  }
  export const AUDIO_MASTER_HZ: number;
  export const AUDIO_SILENT_SUM: number;
  export const AUDIO_PI_REST: number;
  export function nextAudioLevels(machine: NextMachine): NextAudioLevels;
  export function mixNextAudioLevels(machine: NextMachine): NextAudioLevels;
  export function audioSumToPcm(sum: number): number;
  export function beginAudioCapture(machine: NextMachine): void;
  export function endAudioCapture(machine: NextMachine): void;
  export function renderNextAudioCapturePcm(machine: NextMachine, sampleRate?: number): Int16Array;
  export function syncAudio(machine: NextMachine): void;
  export function mixAy(ayState: NextMachine['audio']['ay'], nextRegs: Uint8Array): { left: number; right: number };
  export function mixDac(dacState: NextMachine['audio']['dac']): { left: number; right: number };
  export function writeAyAddressPort(machine: NextMachine, value: number): void;
  export function writeAyDataPort(machine: NextMachine, value: number): void;
  export function readAyAddressPort(machine: NextMachine): number;
  export function readAyInfoPort(machine: NextMachine): number;
  export function writeDacPort(machine: NextMachine, port: number, value: number): boolean;
  export function writeDacNextReg(machine: NextMachine, reg: number, value: number): boolean;
  export function writeBeeperBits(machine: NextMachine, value: number): void;
  export function readDmaPort(machine: NextMachine): number;
  export function writeDmaPort(machine: NextMachine, port: number, value: number): void;
  export function advanceDma(machine: NextMachine): void;
  export function frameInterruptWindowActive(machine: NextMachine, t: number, multiplier: number): boolean;
  export function nextInterruptActive(machine: NextMachine, t: number, multiplier: number): boolean;
  // NextMachine audio helpers (also available as methods on the instance).
  export const NEXT_FRAME_LINES: number;
  export const NEXT_LINE_DOTS: number;
  export const NEXT_FRAME_DOTS: number;
  export const NEXT_FRAME_BASE_T: number;
  export const SPRITE_STATUS_COLLISION: number;
  export const SPRITE_STATUS_MAX: number;
  export function layer2Visible(nextRegs: Uint8Array): boolean;
  export function layer2Mode(nextRegs: Uint8Array): number;
  export function layer2ScrollX(nextRegs: Uint8Array): number;
  export function paletteFrom8(value: number): number;
  export function paletteEntryFromBank(
    video: NextMachine['video'],
    bank: number,
    index: number,
  ): number;
  export function paletteEntry(
    video: NextMachine['video'],
    nextRegs: Uint8Array,
    layer: 'ula' | 'layer2' | 'sprites' | 'tilemap',
    index: number,
  ): number;
  export function paletteRgb8(value: number): [number, number, number];
  export function paletteRgb9(colour9: number): [number, number, number];
  export function readNex(input: Uint8Array | number[]): NexImage;
  export function writeNex(image: WriteNexImage): Uint8Array;
  export const NEX_SIGNATURE: string;
  export const NEX_HEADER_SIZE: number;
  export const NEX_VERSIONS: readonly string[];
  export const NEX_WRITE_VERSION: string;
  export const NEX_MAX_BANKS: number;
  export const NEX_BANK_ORDER: readonly number[];
  export const NEX_LOADING_SCREEN_BLOCKS: readonly { flag: number; size: number; kind: string }[];

  // --- .z80 snapshot codec (snapshot-z80.mjs) -------------------------------
  // The community .z80 snapshot format: registers + 64 KB memory + border. WRITES
  // version 3, READS v1/v2/v3 (dna/domain/snapshot-z80.md). Consumed by the toolkit's
  // `.zxstate` session codec (it wraps a writeZ80 snapshot) and by `state export --z80`
  // (which writes the bytes directly). Round-tripping preserves RAM + register file +
  // border (NOT the separate `halted`/`memptr`, which the .zxstate envelope carries).
  export interface Z80Snapshot {
    registers: Record<string, number>;
    memory: Uint8Array;
    border: number;
    version: number;
  }
  export function writeZ80(state: {
    registers?: Record<string, number>;
    memory: Uint8Array | ArrayLike<number>;
    border?: number;
  }): Uint8Array;
  /** Throws `Error("readZ80: …")` when `bytes` is not a complete 48K snapshot (FMT-Z80-VALIDATE-001). */
  export function readZ80(bytes: Uint8Array | ArrayLike<number>): Z80Snapshot;

  // --- .tap tape-image codec (tap-format.mjs) -------------------------------
  // The community .tap block stream: each block is [len:2 LE][flag][data][XOR checksum]
  // (dna/domain/file-formats.md FMT-TAP-*). Tape, like a snapshot, is a file the machine
  // loads; consumed by the loadable-format emitter (`build --tap` / `state export --tap`).
  export interface TapBlock {
    flag: number;
    data: Uint8Array;
    checksum: number;
  }
  export function tapChecksum(flag: number, data: Uint8Array | ArrayLike<number>): number;
  export function parseTap(bytes: Uint8Array | ArrayLike<number>): TapBlock[];
  export function serializeTap(
    blocks: ReadonlyArray<{ flag: number; data: Uint8Array | ArrayLike<number> }>,
  ): Uint8Array;

  // --- .tzx tape-archive codec (tzx-format.mjs) -----------------------------
  // The TZX v1.20 block stream (dna/domain/file-formats.md FMT-TZX-*). Only the data
  // blocks (0x10 standard, 0x11 turbo, 0x14 pure data) carry `data`; the signal,
  // control (FMT-TZX-CONTROL-001) and informational (FMT-TZX-INFO-001) blocks carry
  // their own fields, so a loader picks the blocks that have `data`.
  export interface TzxBlock {
    id: number;
    data?: Uint8Array;
    [field: string]: unknown;
  }
  /** Throws on a bad signature, a truncated block or an unsupported block ID. */
  export function parseTzx(bytes: Uint8Array | ArrayLike<number>): {
    version: { major: number; minor: number };
    blocks: TzxBlock[];
  };

  // --- ROM tape pulse encoding (tape-pulses.mjs) ----------------------------
  // A block body [flag, ...data, checksum] -> the EAR pulse stream the ROM LD-BYTES reads
  // (dna/domain/tape-loading.md TAPE-PULSE-*).
  export function blockToPulses(body: Uint8Array | ArrayLike<number>): number[];
  export function bytePulses(byte: number): number[];

  // --- ROM tape edge / instant loading (tape-edge-load.mjs) -----------------
  // `edgeLoad` drives the opaque ROM `LD-BYTES` (0x0556) over the EAR pulse stream;
  // `instantLoad` reproduces the same observable result without running the ROM
  // (dna/domain/tape-loading.md TAPE-EDGE-* / TAPE-INSTANT-*). Register contract:
  // ix = RAM destination, de = data byte count, flag = expected flag byte.
  export interface TapeLoadOptions {
    ix: number;
    de: number;
    flag: number;
    load?: boolean;
    tStateBudget?: number;
    sentinel?: number;
  }
  export interface TapeLoadResult {
    ok: boolean;
    reason: string;
    bytesLoaded: number;
    tStates: number;
  }
  export function edgeLoad(
    machine: Machine,
    pulses: ArrayLike<number>,
    options: TapeLoadOptions,
  ): TapeLoadResult;
  export function instantLoad(
    machine: Machine,
    body: Uint8Array | ArrayLike<number>,
    options: Pick<TapeLoadOptions, 'ix' | 'de' | 'flag' | 'load'>,
  ): TapeLoadResult;
  export const LD_BYTES_ENTRY: number;

  // --- Maskable interrupt acceptance (interrupt.mjs) ------------------------
  // Consumed by the run service's instruction-granular observed loop to mirror
  // Machine.runFrame's interrupt sampling (MACHINE-FRAME-LOOP-001).
  export interface InterruptResult {
    registers: MachineRegisters;
    tStates: number;
    accepted: boolean;
    halted: boolean;
  }
  export function acceptInterrupt(args: {
    registers: MachineRegisters;
    memory: Uint8Array;
    halted?: boolean;
    dataBus?: number;
    /** Writes below this address are ignored (a write-protected ROM); default 0. */
    romTop?: number;
  }): InterruptResult;
  export const INT_DATA_BUS: number;

  // --- Kempston joystick read model (re-exported from @zx-vibes/ula) --------
  // peripherals.md JOY-KEMPSTON-*. Drives the run loop's scheduled `--joy` input.
  export interface KempstonState {
    up?: boolean;
    down?: boolean;
    left?: boolean;
    right?: boolean;
    fire?: boolean;
  }
  export function kempstonByte(state?: KempstonState): number;
  export function kempstonDecodes(port: number): boolean;
  export const KEMPSTON_PORT: number;
  export const KEMPSTON_RIGHT: number;
  export const KEMPSTON_LEFT: number;
  export const KEMPSTON_DOWN: number;
  export const KEMPSTON_UP: number;
  export const KEMPSTON_FIRE: number;

  // --- Screen address decode (re-exported from @zx-vibes/ula) ---------------
  // memory-map.md MM-SCREEN-ADDR-001 / MM-ATTR-ADDR-001. Backs the screen-read
  // primitive's non-blank-cell scan.
  export function displayByteAddress(x: number, y: number): number;
  export function attributeAddress(x: number, y: number): number;
}
