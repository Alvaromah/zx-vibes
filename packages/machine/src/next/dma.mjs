// ZX Spectrum Next DMA (M5, dna/domain/next-audio.md, ADR-0037).
// zxnDMA at low-byte port 0x6B (exact block length) and Zilog-DMA mode at low-byte
// port 0x0B (length+1), following the Next FPGA dma.vhd register protocol:
// WR0-WR6, LOAD/ENABLE/CONTINUE/RESET/status read sequence, port A/B memory or
// IO, increment/decrement/fixed addressing, continuous/burst mode, WR2 prescaler
// (one byte every 32*prescaler master cycles), auto restart and read mask.
import { currentAudioMaster } from "./audio/state.mjs";

const DMA_DEFAULT_PERIOD_MASTER = 48; // ~6 CPU T-states at 3.5 MHz (28 MHz / 48)

export function createDmaState() {
  return {
    directionAtoB: true,
    portAIsIO: false,
    portBIsIO: false,
    portAMode: 1, // 0 decrement, 1 increment, 2/3 fixed
    portBMode: 1,
    portAStart: 0,
    portBStart: 0,
    blockLength: 0,
    mode: 1, // WR4 bits 6-5: 0/1 continuous, 2 burst
    autoRestart: false,
    ceWait: false,
    prescaler: 0,
    timingA: 1,
    timingB: 1,
    readMask: 0x7f,
    readSeq: [],
    readIndex: 0,
    pendingReadMask: false,
    pending: [],
    addrA: 0,
    addrB: 0,
    transferred: 0,
    active: false,
    statusEndOfBlock: true,
    statusAtLeastOne: false,
    nextTransferMaster: 0,
    periodMaster: DMA_DEFAULT_PERIOD_MASTER,
    zilogMode: false,
    transferring: false,
  };
}

export function resetDmaState(dma) {
  Object.assign(dma, createDmaState());
}

function queueParams(dma, fields) {
  dma.pending.push(...fields);
}

function transferLength(dma) {
  return dma.zilogMode ? ((dma.blockLength + 1) & 0x1ffff) : dma.blockLength & 0xffff;
}

function stepAddress(dma, address, mode) {
  if (mode === 1) return (address + 1) & 0xffff;
  if (mode === 0) return (address - 1) & 0xffff;
  return address & 0xffff;
}

function readDmaValue(dma, field) {
  switch (field) {
    case "status":
      return 0x1a | (dma.statusEndOfBlock ? 0x20 : 0) | (dma.statusAtLeastOne ? 1 : 0);
    case "counterLow":
      return dma.transferred & 0xff;
    case "counterHigh":
      return (dma.transferred >> 8) & 0xff;
    case "portALow":
      return dma.addrA & 0xff;
    case "portAHigh":
      return (dma.addrA >> 8) & 0xff;
    case "portBLow":
      return dma.addrB & 0xff;
    case "portBHigh":
      return (dma.addrB >> 8) & 0xff;
    default:
      return 0;
  }
}

function initializeReadSequence(dma, mask = dma.readMask) {
  const fields = [];
  if (mask & 0x01) fields.push("status");
  if (mask & 0x02) fields.push("counterLow");
  if (mask & 0x04) fields.push("counterHigh");
  if (mask & 0x08) fields.push("portALow");
  if (mask & 0x10) fields.push("portAHigh");
  if (mask & 0x20) fields.push("portBLow");
  if (mask & 0x40) fields.push("portBHigh");
  dma.readSeq = fields.length > 0 ? fields : ["status"];
  dma.readIndex = 0;
}

export function readDmaPort(machine) {
  const dma = machine.dma;
  if (dma.readSeq.length === 0) initializeReadSequence(dma);
  const field = dma.readSeq[dma.readIndex % dma.readSeq.length];
  dma.readIndex = (dma.readIndex + 1) % dma.readSeq.length;
  return readDmaValue(dma, field) & 0xff;
}

function loadDma(dma) {
  dma.addrA = dma.portAStart & 0xffff;
  dma.addrB = dma.portBStart & 0xffff;
  dma.transferred = 0;
  dma.statusEndOfBlock = true;
}

function transferByte(machine, dma, masterOverride) {
  const srcIsIO = dma.directionAtoB ? dma.portAIsIO : dma.portBIsIO;
  const dstIsIO = dma.directionAtoB ? dma.portBIsIO : dma.portAIsIO;
  const srcAddress = (dma.directionAtoB ? dma.addrA : dma.addrB) & 0xffff;
  const dstAddress = (dma.directionAtoB ? dma.addrB : dma.addrA) & 0xffff;
  const byte = srcIsIO
    ? machine._busIo.read(srcAddress) & 0xff
    : machine.memory[srcAddress] & 0xff;
  dma.statusAtLeastOne = true;
  if (masterOverride !== undefined) machine.audio.overrideMaster = masterOverride;
  try {
    if (dstIsIO) machine._busIo.write(dstAddress, byte);
    else machine.memory[dstAddress] = byte;
  } finally {
    if (masterOverride !== undefined) machine.audio.overrideMaster = null;
  }
  dma.addrA = stepAddress(dma, dma.addrA, dma.portAMode);
  dma.addrB = stepAddress(dma, dma.addrB, dma.portBMode);
  dma.transferred += 1;
}

function finishBlock(dma) {
  dma.statusEndOfBlock = false;
  if (dma.autoRestart) {
    dma.addrA = dma.portAStart & 0xffff;
    dma.addrB = dma.portBStart & 0xffff;
    dma.transferred = 0;
  } else {
    dma.active = false;
  }
}

function executeSyncBlock(machine, dma) {
  const length = transferLength(dma);
  const master = currentAudioMaster(machine);
  dma.transferring = true;
  try {
    for (let i = 0; i < length && dma.active; i += 1) {
      transferByte(machine, dma, master);
    }
    // Synchronous mode performs one block per ENABLE (auto restart is timed in burst).
    dma.active = false;
    dma.statusEndOfBlock = false;
    if (dma.autoRestart) {
      dma.addrA = dma.portAStart & 0xffff;
      dma.addrB = dma.portBStart & 0xffff;
      dma.transferred = 0;
    }
  } finally {
    dma.transferring = false;
  }
}

function startDma(machine, dma) {
  if (dma.active) return;
  if (dma.blockLength === 0 && !dma.zilogMode) {
    dma.active = false;
    dma.statusEndOfBlock = false;
    return;
  }
  dma.active = true;
  const timedBurst = dma.mode === 2 && dma.prescaler > 0;
  if (timedBurst) {
    dma.periodMaster = 32 * dma.prescaler;
    dma.nextTransferMaster = currentAudioMaster(machine) + dma.periodMaster;
    return;
  }
  executeSyncBlock(machine, dma);
}

/** Advance timed burst DMA transfers up to the current machine master time. */
export function advanceDma(machine) {
  const dma = machine.dma;
  if (!dma || !dma.active || dma.transferring) return;
  if (!(dma.mode === 2 && dma.prescaler > 0)) return;
  const master = currentAudioMaster(machine);
  const length = transferLength(dma);
  if (length === 0) {
    finishBlock(dma);
    return;
  }
  dma.transferring = true;
  try {
    let guard = 0;
    while (dma.active && master >= dma.nextTransferMaster && guard < 4096) {
      guard += 1;
      transferByte(machine, dma, dma.nextTransferMaster);
      dma.nextTransferMaster += dma.periodMaster;
      if (dma.transferred >= length) finishBlock(dma);
    }
  } finally {
    dma.transferring = false;
  }
}

function handleDmaCommand(machine, dma, command) {
  switch (command) {
    case 0xc3: // reset
      dma.active = false;
      dma.statusEndOfBlock = true;
      dma.statusAtLeastOne = false;
      dma.timingA = 1;
      dma.timingB = 1;
      dma.prescaler = 0;
      dma.autoRestart = false;
      dma.ceWait = false;
      dma.pending = [];
      dma.pendingReadMask = false;
      dma.readMask = 0x7f;
      dma.readSeq = [];
      return;
    case 0xc7:
      dma.timingA = 1;
      dma.prescaler = 0;
      return;
    case 0xcb:
      dma.timingB = 1;
      dma.prescaler = 0;
      return;
    case 0xcf: // LOAD
      loadDma(dma);
      return;
    case 0xd3: // CONTINUE
      dma.transferred = 0;
      dma.statusEndOfBlock = true;
      return;
    case 0x87: // ENABLE DMA
      startDma(machine, dma);
      return;
    case 0x83: // DISABLE DMA
      dma.active = false;
      return;
    case 0xbf: // READ STATUS BYTE
      dma.readSeq = ["status"];
      dma.readIndex = 0;
      return;
    case 0x8b: // REINITIALIZE STATUS BYTE
      dma.statusEndOfBlock = true;
      dma.statusAtLeastOne = false;
      return;
    case 0xa7: // INITIALIZE READ SEQUENCE
      initializeReadSequence(dma, dma.readMask);
      return;
    case 0xbb: // READ MASK FOLLOWS
      dma.pendingReadMask = true;
      return;
    default:
      // Unimplemented Z80 DMA commands are ignored.
      return;
  }
}

/** Process a pending register-parameter byte or decode a new base/command byte. */
function processDmaWrite(machine, dma, value) {
  const v = value & 0xff;
  if (dma.pending.length > 0) {
    const field = dma.pending.shift();
    switch (field) {
      case "portAStartLow": dma.portAStart = (dma.portAStart & 0xff00) | v; break;
      case "portAStartHigh": dma.portAStart = (dma.portAStart & 0x00ff) | (v << 8); break;
      case "blockLenLow": dma.blockLength = (dma.blockLength & 0xff00) | v; break;
      case "blockLenHigh": dma.blockLength = (dma.blockLength & 0x00ff) | (v << 8); break;
      case "timingA":
        dma.timingA = v & 0x03;
        if ((v & 0x20) !== 0) queueParams(dma, ["timingAExtra"]);
        break;
      case "timingB":
        dma.timingB = v & 0x03;
        if ((v & 0x20) !== 0) queueParams(dma, ["prescaler"]);
        break;
      case "prescaler":
        dma.prescaler = v;
        break;
      case "portBStartLow": dma.portBStart = (dma.portBStart & 0xff00) | v; break;
      case "portBStartHigh": dma.portBStart = (dma.portBStart & 0x00ff) | (v << 8); break;
      default:
        break;
    }
    return;
  }
  if (dma.pendingReadMask) {
    dma.pendingReadMask = false;
    dma.readMask = v;
    initializeReadSequence(dma, dma.readMask);
    return;
  }
  // WR0 base: bit7=0, operation bits1-0 must be non-zero.
  if ((v & 0x80) === 0 && (v & 0x03) !== 0) {
    dma.directionAtoB = (v & 0x04) !== 0;
    const params = [];
    if (v & 0x08) params.push("portAStartLow");
    if (v & 0x10) params.push("portAStartHigh");
    if (v & 0x20) params.push("blockLenLow");
    if (v & 0x40) params.push("blockLenHigh");
    queueParams(dma, params);
    return;
  }
  // WR1 base: 0XXXX100.
  if ((v & 0x80) === 0 && (v & 0x07) === 0x04) {
    dma.portAIsIO = (v & 0x08) !== 0;
    dma.portAMode = (v >> 4) & 0x03;
    if ((v & 0x40) !== 0) queueParams(dma, ["timingA"]);
    return;
  }
  // WR2 base: 0XXXX000.
  if ((v & 0x80) === 0 && (v & 0x07) === 0x00) {
    dma.portBIsIO = (v & 0x08) !== 0;
    dma.portBMode = (v >> 4) & 0x03;
    if ((v & 0x40) !== 0) queueParams(dma, ["timingB"]);
    return;
  }
  // WR3 base: 1XXXXX00.
  if ((v & 0x80) !== 0 && (v & 0x03) === 0x00) {
    if ((v & 0x40) !== 0) startDma(machine, dma);
    return;
  }
  // WR4 base: 1XXXXX01.
  if ((v & 0x80) !== 0 && (v & 0x03) === 0x01) {
    dma.mode = (v >> 5) & 0x03;
    const params = [];
    if (v & 0x04) params.push("portBStartLow");
    if (v & 0x08) params.push("portBStartHigh");
    queueParams(dma, params);
    return;
  }
  // WR5 base: 10XXX010.
  if ((v & 0xc0) === 0x80 && (v & 0x07) === 0x02) {
    dma.ceWait = (v & 0x10) !== 0;
    dma.autoRestart = (v & 0x20) !== 0;
    return;
  }
  // WR6 command: 1XXXXX11.
  if ((v & 0x80) !== 0 && (v & 0x03) === 0x03) {
    handleDmaCommand(machine, dma, v);
  }
}

/** Write to the DMA port (low byte 0x6B = zxnDMA, 0x0B = Zilog mode). */
export function writeDmaPort(machine, port, value) {
  const dma = machine.dma;
  if (dma.transferring) return;
  dma.zilogMode = (port & 0xff) === 0x0b;
  processDmaWrite(machine, dma, value);
}

