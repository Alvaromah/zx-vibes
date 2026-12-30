// ZX Spectrum Next memory model (M2): 2 MiB backing RAM, eight 8 KiB MMU slots
// selected by NextRegs 0x50-0x57, and the optional 16 KiB ROM page 0xFF in slots
// 0/1 (dna/domain/next-machine.md, NEX-MACHINE-MMU-*).
//
// The Z80/toolkit contract is still a flat 64 KiB `Uint8Array`-like `memory`:
// `createNextMemoryView()` returns a Proxy that maps every 0..0xFFFF access through
// the live MMU slots, so writes land in the 2 MiB backing store and aliased slots
// stay coherent. Page 0xFF in slots 0/1 reads the (optional) ROM and ignores writes;
// other slots mapped to 0xFF and pages 224..254 read 0 and ignore writes.
export const NEXT_PAGE_SIZE = 0x2000;
export const NEXT_PAGE_SHIFT = 13;
export const NEXT_MMU_SLOTS = 8;
export const NEXT_MMU_FIRST_REG = 0x50;
export const NEXT_RAM_PAGES = 224; // 1792 KiB of user RAM (0x00..0xDF, 16K banks 0..111)
export const NEXT_BACKING_PAGES = 256; // 2 MiB backing store (pages 0xE0..0xFF reserved)
export const NEXT_RAM_SIZE = NEXT_BACKING_PAGES * NEXT_PAGE_SIZE;
export const NEXT_ROM_PAGE = 0xff;
export const NEXT_ROM_SIZE = 0x4000;
/** Reset MMU mapping (Memory map wiki): ROM/ROM at 0x0000, then bank 5/2/0 layout. */
export const NEXT_MMU_RESET = Object.freeze([0xff, 0xff, 10, 11, 4, 5, 0, 1]);

function slotPage(machine, slot) {
  return machine.nextRegs[NEXT_MMU_FIRST_REG + slot] & 0xff;
}

/** Resolve the Layer 2 paged bank for a bottom-memory address, or -1 when unhandled. */
function layer2PagedBank(machine, address, forWrite) {
  const config = machine.l2Config ?? 0;
  if ((config & (forWrite ? 0x01 : 0x04)) === 0) return -1;
  const third = (config >> 6) & 0x03;
  const limit = third === 3 ? 0xc000 : 0x4000;
  if (address >= limit) return -1;
  const shadow = (config & 0x08) !== 0;
  const basePage = shadow ? machine.nextRegs[0x13] : machine.nextRegs[0x12];
  const offset = (machine.l2Offset ?? 0) & 0x07;
  const bank = (basePage & 0x7f) + offset + (third === 3 ? address >>> 14 : third);
  return bank < 112 ? bank : -1;
}

function readLayer2Mapped(machine, address) {
  const bank = layer2PagedBank(machine, address, false);
  if (bank < 0) return null;
  return machine.ram[(bank << 14) | (address & 0x3fff)] ?? 0;
}

function writeLayer2Mapped(machine, address, value) {
  const bank = layer2PagedBank(machine, address, true);
  if (bank < 0) return false;
  machine.ram[(bank << 14) | (address & 0x3fff)] = value & 0xff;
  return true;
}

/** Read one byte from the CPU-visible window (0x0000-0xFFFF) through the MMU. */
export function readNextMemory(machine, address) {
  const addr = address & 0xffff;
  const mapped = readLayer2Mapped(machine, addr);
  if (mapped !== null) return mapped;
  const slot = addr >>> NEXT_PAGE_SHIFT;
  const offset = addr & (NEXT_PAGE_SIZE - 1);
  const page = slotPage(machine, slot);
  if (page === NEXT_ROM_PAGE) {
    return slot < 2 ? (machine.rom[(slot << NEXT_PAGE_SHIFT) | offset] ?? 0) : 0;
  }
  if (page >= NEXT_RAM_PAGES) return 0;
  return machine.ram[(page << NEXT_PAGE_SHIFT) | offset] ?? 0;
}

/** Write one byte to the CPU-visible window; ROM and reserved pages ignore writes. */
export function writeNextMemory(machine, address, value) {
  const addr = address & 0xffff;
  if (writeLayer2Mapped(machine, addr, value)) return;
  const slot = addr >>> NEXT_PAGE_SHIFT;
  const offset = addr & (NEXT_PAGE_SIZE - 1);
  const page = slotPage(machine, slot);
  if (page === NEXT_ROM_PAGE || page >= NEXT_RAM_PAGES) return;
  machine.ram[(page << NEXT_PAGE_SHIFT) | offset] = value & 0xff;
}

/** Read one byte of an 8 KiB RAM page (page 0..223), independent of the MMU. */
export function readNextPage(machine, page, offset = 0) {
  const p = page & 0xff;
  if (p >= NEXT_RAM_PAGES) return 0;
  return machine.ram[(p << NEXT_PAGE_SHIFT) | (offset & (NEXT_PAGE_SIZE - 1))] ?? 0;
}

/** Copy bytes into an 8 KiB RAM page (page 0..223) at `offset`. */
export function writeNextPage(machine, page, bytes, offset = 0) {
  const p = page & 0xff;
  if (p >= NEXT_RAM_PAGES) {
    throw new Error(`Cannot write Next RAM page ${p}: only pages 0..${NEXT_RAM_PAGES - 1} are user RAM`);
  }
  const start = offset | 0;
  if (start < 0 || start + bytes.length > NEXT_PAGE_SIZE) {
    throw new Error(
      `Write of ${bytes.length} byte(s) at offset ${start} overruns Next page ${p} (${NEXT_PAGE_SIZE} bytes)`,
    );
  }
  machine.ram.set(bytes, (p << NEXT_PAGE_SHIFT) + start);
  return bytes.length;
}

/** A copy of the current 64 KiB window as a real Uint8Array. */
export function readNextWindow(machine) {
  const out = new Uint8Array(0x10000);
  for (let addr = 0; addr < 0x10000; addr += 1) out[addr] = readNextMemory(machine, addr);
  return out;
}

/**
 * The flat 64 KiB `memory` facade over the Next MMU. Numeric gets/sets map through
 * the live slots; `slice`/`subarray` return window copies; `set` writes the window.
 */
export function createNextMemoryView(machine) {
  const target = new Uint8Array(0);
  const isIndex = (prop) => {
    if (typeof prop !== "string" || prop.length === 0) return false;
    const c = prop.charCodeAt(0);
    if (c < 48 || c > 57) return false;
    const index = Number(prop);
    return Number.isInteger(index) && index >= 0 && index < 0x10000;
  };
  return new Proxy(target, {
    get(_t, prop) {
      if (isIndex(prop)) return readNextMemory(machine, Number(prop));
      if (prop === "length" || prop === "byteLength") return 0x10000;
      if (prop === "slice") {
        return (start = 0, end = 0x10000) => readNextWindow(machine).slice(start, end);
      }
      if (prop === "subarray") {
        return (start = 0, end = 0x10000) => readNextWindow(machine).subarray(start, end);
      }
      if (prop === "set") {
        return (source, offset = 0) => {
          for (let i = 0; i < source.length; i += 1) {
            writeNextMemory(machine, ((offset | 0) + i) & 0xffff, source[i]);
          }
        };
      }
      if (prop === "fill") {
        return (value, start = 0, end = 0x10000) => {
          for (let a = start & 0xffff; a < (end & 0xffff); a += 1) {
            writeNextMemory(machine, a, value);
          }
        };
      }
      if (prop === Symbol.iterator) return () => readNextWindow(machine)[Symbol.iterator]();
      if (prop === "toString") return () => readNextWindow(machine).toString();
      return Reflect.get(target, prop);
    },
    set(_t, prop, value) {
      if (isIndex(prop)) {
        writeNextMemory(machine, Number(prop), Number(value) & 0xff);
        return true;
      }
      return Reflect.set(target, prop, value);
    },
    has(_t, prop) {
      if (prop === "length" || prop === "byteLength") return true;
      if (isIndex(prop)) return true;
      return Reflect.has(target, prop);
    },
  });
}
