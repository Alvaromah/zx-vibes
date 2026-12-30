// @zx-vibes/machine — regenerated 48K ZX Spectrum machine layer.
//
// Joins the regenerated CPU (@zx-vibes/cpu) and ULA timing model (@zx-vibes/ula)
// into a running machine: interrupt acceptance at instruction boundaries and
// per-access memory contention threaded onto the executed stream. Authored from
// the project DNA (dna/domain/machine-execution.md) and decided by the machine
// conformance fixtures (dna/conformance/machine/*.json).
export { Machine, createMachine, RESET_REGISTERS } from "./machine.mjs";
// ZX Spectrum Next machine profile (M2, ADR-0033/ADR-0034): Z80N + 2 MiB MMU RAM +
// NextReg bus + turbo-scaled frame clock, plus the `.nex` image codec.
export {
  NextMachine,
  createNextMachine,
  NEXT_RESET_REGISTERS,
  NEXT_BASE_FRAME_T_STATES,
  NEXT_CPU_CLOCK_HZ,
  NEXT_BANK_COUNT,
} from "./next/next.mjs";
export {
  NEXT_PAGE_SIZE,
  NEXT_RAM_PAGES,
  NEXT_BACKING_PAGES,
  NEXT_RAM_SIZE,
  NEXT_ROM_PAGE,
  NEXT_ROM_SIZE,
  NEXT_MMU_RESET,
  readNextMemory,
  writeNextMemory,
  readNextPage,
  writeNextPage,
  readNextWindow,
} from "./next/mmu.mjs";
export {
  NEXTREG_SELECT_PORT,
  NEXTREG_ACCESS_PORT,
  NEXT_SPEED_MULTIPLIERS,
  nextSpeedMultiplier,
  readNextReg,
  writeNextReg,
  resetNextRegs,
} from "./next/nextregs.mjs";
// Next video (M3, ADR-0035): palettes, ULA/ULANext, Layer 2, compositor.
export {
  NEXT_PALETTE_ENTRIES,
  NEXT_PALETTE_BANKS,
  NEXT_PALETTE_PRIORITY,
  NEXT_PALETTE_COLOUR_MASK,
  NEXT_DEFAULT_ULA_PALETTE,
  paletteFrom8,
  paletteRgb8,
  paletteRgb9,
  paletteEntryColour,
  paletteEntryPriority,
  isTransparentColour,
  paletteEntryFromBank,
  paletteEntry,
  fallbackColour9,
} from "./next/video/palette.mjs";
export {
  readVideoReg,
  writeVideoReg,
  videoResetRegDefaults,
  applyNexLoaderDefaults,
} from "./next/video/registers.mjs";
export { ulaScreenBank, readUlaImage, renderUlaPixel, ulaBorderColour9, sampleLoresPixel } from "./next/video/ula.mjs";
export { layer2Visible, layer2Mode, layer2ScrollX, sampleLayer2Pixel } from "./next/video/layer2.mjs";
// Next advanced video (M4, ADR-0036): sprites, tilemap, copper, raster and state.
export {
  resolveSprites,
  sampleSpritesPixel,
  sampleResolvedSprite,
  spritesOnLine,
  spritePixelVisible,
  readSpriteAttribute,
  writeSpriteAttribute,
  readSpriteStatus,
  selectSpriteSlot,
  uploadSpriteAttributeByte,
  uploadSpritePatternByte,
  SPRITE_STATUS_COLLISION,
  SPRITE_STATUS_MAX,
} from "./next/video/sprites.mjs";
export {
  readTilemapMemory,
  tilemapEnabled,
  sampleTilemapPixel,
} from "./next/video/tilemap.mjs";
export {
  readCopperReg,
  copperWaitTime,
  runCopperUntil,
  writeCopperReg,
} from "./next/video/copper.mjs";
export {
  NEXT_FRAME_LINES,
  NEXT_LINE_DOTS,
  NEXT_FRAME_DOTS,
  NEXT_LINE_BASE_T,
  NEXT_FRAME_BASE_T,
  NEXT_DISPLAY_START_LINE,
  NEXT_WIDE_START_LINE,
  NEXT_DISPLAY_LINES,
  rasterLineOffset,
  lineNumberForFrameLine,
  frameLineForLineNumber,
  rasterPosition,
  activeVideoLine,
  frameInterruptWindowActive,
  lineInterruptWindowActive,
  nextInterruptActive,
  hasRasterSnapshots,
} from "./next/video/raster.mjs";
export {
  NEXT_FRAME_WIDTH,
  NEXT_FRAME_HEIGHT,
  NEXT_FRAME_SIZE,
  renderNextFrame,
  nextBorderRgb,
} from "./next/video/compositor.mjs";
export { advanceNextVideo } from "./next/video/timeline.mjs";
// Next audio + DMA (M5, ADR-0037).
export {
  AY_CHIP_COUNT,
  AY_TICK_MASTER_CYCLES,
  AY_VOLUME_TABLE_YM,
  AY_VOLUME_TABLE_AY,
  createAyChipState,
  resetAyChip,
  createAyState,
  resetAyState,
  advanceAyToMaster,
  ayChipOutputs,
  mixAy,
  writeAyAddressPort,
  writeAyDataPort,
  readAyAddressPort,
  readAyInfoPort,
} from "./next/audio/ay.mjs";
export {
  createDacState,
  resetDacState,
  dacEnabled,
  writeDacNextReg,
  writeDacPort,
  mixDac,
} from "./next/audio/dac.mjs";
export {
  AUDIO_PI_REST,
  AUDIO_SILENT_SUM,
  mixNextAudioLevels,
  audioSumToPcm,
} from "./next/audio/mixer.mjs";
export {
  AUDIO_MASTER_HZ,
  createAudioState,
  resetAudioState,
  currentAudioMaster,
  syncAudio,
  recordAudioEvent,
  beginAudioCapture,
  endAudioCapture,
  nextAudioLevels,
  renderNextAudioCapturePcm,
} from "./next/audio/state.mjs";
export {
  readAudioPort,
  writeAudioPort,
  writeBeeperBits,
} from "./next/audio/ports.mjs";
export { applyAudioControl, audioResetRegDefaults } from "./next/audio/control.mjs";
export {
  createDmaState,
  resetDmaState,
  readDmaPort,
  writeDmaPort,
  advanceDma,
} from "./next/dma.mjs";
export {
  readNex,
  writeNex,
  NEX_SIGNATURE,
  NEX_HEADER_SIZE,
  NEX_VERSIONS,
  NEX_WRITE_VERSION,
  NEX_MAX_BANKS,
  NEX_BANK_ORDER,
  NEX_LOADING_SCREEN_BLOCKS,
} from "./nex-format.mjs";
export { acceptInterrupt, acceptNmi, INT_DATA_BUS, IM01_T_STATES, IM2_T_STATES, NMI_VECTOR, NMI_T_STATES } from "./interrupt.mjs";
export { readZ80, writeZ80, compressZ80, decompressZ80 } from "./snapshot-z80.mjs";
// `.tap` tape-image codec (dna/domain/file-formats.md FMT-TAP-*) — tape, like a
// snapshot, is a file the machine loads, so it lives beside the .z80 codec.
export { tapChecksum, parseTap, serializeTap } from "./tap-format.mjs";
// `.tzx` tape-image codec (dna/domain/file-formats.md FMT-TZX-*) — the versioned,
// pulse-level tape archive, beside the .tap codec.
export { parseTzx, serializeTzx, TZX_SIGNATURE, TZX_VERSION } from "./tzx-format.mjs";
// ROM tape encoding (dna/domain/tape-loading.md TAPE-PULSE-*) — a block body becomes
// the EAR pulse stream (pilot/sync/bit pulses) the real ROM LD-BYTES reads.
export {
  blockToPulses,
  bytePulses,
  PILOT_PULSE_T,
  PILOT_PULSES_HEADER,
  PILOT_PULSES_DATA,
  SYNC1_T,
  SYNC2_T,
  BIT0_PULSE_T,
  BIT1_PULSE_T,
} from "./tape-pulses.mjs";
// ROM tape edge-loading (dna/domain/tape-loading.md "Edge loading" TAPE-EDGE-*) — the
// opaque ROM LD-BYTES (0x0556) consumes the EAR pulse stream on port 0xFE b6 and loads a
// block byte-for-byte into RAM. The tape deck implements the machine io contract.
// `instantLoad` is the instant/trap counterpart: it reproduces the same observable result
// without running the ROM (its correctness is `instant == edge` for the same block).
export {
  createTapeDeck,
  edgeLoad,
  edgeLoadWithDeck,
  instantLoad,
  LD_BYTES_ENTRY,
} from "./tape-edge-load.mjs";
// Screen-address decode lives in @zx-vibes/ula; re-export it from the integrated
// machine entry so a machine consumer can map a screen pixel to its display/attribute
// byte (dna/domain/memory-map.md, MM-SCREEN-ADDR-001 / MM-ATTR-ADDR-001).
export {
  displayByteAddress,
  displayLineAddress,
  attributeAddress,
  DISPLAY_FILE_BASE,
  DISPLAY_FILE_END,
  DISPLAY_FILE_SIZE,
  ATTR_FILE_BASE,
  ATTR_FILE_END,
  ATTR_FILE_SIZE,
} from "@zx-vibes/ula";
// Floating-bus read model also lives in @zx-vibes/ula; re-export it from the
// integrated machine entry so a machine consumer can resolve an IN from an
// undriven (odd) port (dna/domain/ula-timing.md "Floating bus", ULA-FLOATBUS-*;
// scoped per ADR-0026 — the in-window byte is deferred with A5, never fabricated).
export {
  portFloats,
  floatingBusByte,
  activeDisplayFetch,
  FLOATING_BUS_IDLE,
} from "@zx-vibes/ula";
// Kempston joystick read model also lives in @zx-vibes/ula (beside the floating-bus
// model — the Kempston is what carves port 0x1F out of the floating odd-port set);
// re-export it from the integrated machine entry so a machine consumer can resolve an
// IN from the joystick port (dna/domain/peripherals.md, JOY-KEMPSTON-*; ADR-0021).
export {
  kempstonByte,
  kempstonDecodes,
  KEMPSTON_PORT,
  KEMPSTON_RIGHT,
  KEMPSTON_LEFT,
  KEMPSTON_DOWN,
  KEMPSTON_UP,
  KEMPSTON_FIRE,
} from "@zx-vibes/ula";
