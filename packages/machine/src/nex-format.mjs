// ZX Spectrum Next `.nex` file codec (V1.0/V1.1/V1.2 read, V1.2 write) —
// dna/domain/nex-format.md (SpecNext Wiki NEX file format, oldid 11883).
//
// Layout: a 512-byte header, optional palette/screen blocks (skipped by the
// parser and returned when present), then 16 KiB bank data in the fixed order
// 5,2,0,1,3,4,6,7,8..111 for the banks flagged in header bytes 18..129, plus
// optional trailing custom data (ignored).
import { NEXT_BANK_COUNT } from "./next/next.mjs";

export const NEX_SIGNATURE = "Next";
export const NEX_HEADER_SIZE = 512;
export const NEX_VERSIONS = Object.freeze(["V1.0", "V1.1", "V1.2"]);
export const NEX_WRITE_VERSION = "V1.2";
export const NEX_MAX_BANKS = NEXT_BANK_COUNT; // 112 16K banks (0..111)
export const NEX_PALETTE_SIZE = 512;
export const NEX_COPPER_SIZE = 2048;
/** Official loading-screen data blocks in file order: bit flag, byte size, kind. */
export const NEX_LOADING_SCREEN_BLOCKS = Object.freeze([
  { flag: 1, size: 49152, kind: "layer2" },
  { flag: 2, size: 6912, kind: "ula" },
  { flag: 4, size: 12288, kind: "lores" },
  { flag: 8, size: 12288, kind: "hires" },
  { flag: 16, size: 12288, kind: "hicol" },
]);
/** Bank data order in the file (wiki: 5,2,0,1,3,4,6,7,8,...,111). */
export const NEX_BANK_ORDER = Object.freeze([
  5, 2, 0, 1, 3, 4, 6, 7,
  ...Array.from({ length: NEX_MAX_BANKS - 8 }, (_, i) => i + 8),
]);

const VALID_SCREEN_FLAGS_MASK = 0x80 | 0x10 | 0x08 | 0x04 | 0x02 | 0x01;

function fail(message) {
  throw new Error(`Invalid .nex file: ${message}`);
}

function u16(bytes, offset) {
  return (bytes[offset] & 0xff) | ((bytes[offset + 1] & 0xff) << 8);
}

function setU16(bytes, offset, value) {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >> 8) & 0xff;
}

function ascii(bytes, start, length) {
  let out = "";
  for (let i = 0; i < length; i += 1) out += String.fromCharCode(bytes[start + i] & 0xff);
  return out;
}

function toBytes(value, label) {
  if (value instanceof Uint8Array) return value;
  if (Array.isArray(value)) return Uint8Array.from(value);
  fail(`${label} must be a Uint8Array`);
}

/**
 * Parse a `.nex` image. Returns `{ header, banks: [{ bank, data }], palette?, screens? }`.
 * Rejects unknown versions (including the non-official V1.3), bad flags, truncated
 * blocks and a bank count that disagrees with the bank map.
 */
export function readNex(input) {
  const bytes = toBytes(input, "NEX image");
  if (bytes.length < NEX_HEADER_SIZE) fail("shorter than the 512-byte header");
  if (ascii(bytes, 0, 4) !== NEX_SIGNATURE) fail('missing "Next" signature');
  const version = ascii(bytes, 4, 4);
  if (!NEX_VERSIONS.includes(version)) {
    fail(
      `unsupported NEX version ${JSON.stringify(version)} (supported: ${NEX_VERSIONS.join(", ")}; ` +
        "V1.3 is a non-official extension)",
    );
  }
  const ramRequired = bytes[8] & 0xff;
  if (ramRequired !== 0 && ramRequired !== 1) fail(`RAM-required byte must be 0 or 1, got ${ramRequired}`);
  const declaredBanks = bytes[9] & 0xff;
  const loadScreenFlags = bytes[10] & 0xff;
  if ((loadScreenFlags & ~VALID_SCREEN_FLAGS_MASK) !== 0) {
    fail(`unsupported loading-screen flag bits 0x${loadScreenFlags.toString(16)}`);
  }
  const borderRaw = bytes[11] & 0xff;
  if (borderRaw > 7) fail(`border colour must be 0..7, got ${borderRaw}`);
  const border = borderRaw;
  const sp = u16(bytes, 12);
  const pc = u16(bytes, 14);
  const numExtraFiles = u16(bytes, 16);
  const bankFlags = new Uint8Array(NEX_MAX_BANKS);
  let bankCount = 0;
  for (let bank = 0; bank < NEX_MAX_BANKS; bank += 1) {
    const flag = bytes[18 + bank] & 0xff;
    if (flag !== 0 && flag !== 1) fail(`bank ${bank} flag must be 0 or 1, got ${flag}`);
    bankFlags[bank] = flag;
    bankCount += flag;
  }
  if (declaredBanks !== bankCount) {
    fail(`header declares ${declaredBanks} bank(s) but the bank map flags ${bankCount}`);
  }
  const preserveNextRegs = (bytes[134] & 0xff) !== 0;
  if (preserveNextRegs && (bytes[134] & 0xff) !== 1) {
    fail(`preserve-NextRegs byte must be 0 or 1, got ${bytes[134] & 0xff}`);
  }
  const requiredCore = {
    major: bytes[135] & 0xff,
    minor: bytes[136] & 0xff,
    subminor: bytes[137] & 0xff,
  };
  const entryBank = bytes[139] & 0xff;
  if (entryBank >= NEX_MAX_BANKS) {
    fail(`entry bank must be 0..${NEX_MAX_BANKS - 1}, got ${entryBank}`);
  }
  const fileHandleAddr = u16(bytes, 140);
  const header = {
    version,
    ramRequired,
    border,
    sp,
    pc,
    numExtraFiles,
    loadScreenFlags,
    loadBar: bytes[130] & 0xff,
    loadBarColour: bytes[131] & 0xff,
    loadDelay: bytes[132] & 0xff,
    startDelay: bytes[133] & 0xff,
    preserveNextRegs,
    requiredCore,
    hiresColour: bytes[138] & 0xff,
    // V1.0/V1.1 predate the entry-bank/file-handle fields.
    entryBank: version === "V1.2" ? entryBank : 0,
    fileHandleAddr: version === "V1.2" ? fileHandleAddr : 0,
  };

  let offset = NEX_HEADER_SIZE;
  const need = (size, what) => {
    if (offset + size > bytes.length) {
      fail(`truncated file: need ${size} byte(s) for ${what} at offset ${offset}, file is ${bytes.length}`);
    }
  };
  const take = (size, what) => {
    need(size, what);
    const data = bytes.slice(offset, offset + size);
    offset += size;
    return data;
  };

  const hasLayer2 = (loadScreenFlags & 1) !== 0;
  const hasLores = (loadScreenFlags & 4) !== 0;
  const hasPalette = (loadScreenFlags & 128) === 0 && (hasLayer2 || hasLores);
  const palette = hasPalette ? take(NEX_PALETTE_SIZE, "palette block") : undefined;
  const screens = [];
  for (const block of NEX_LOADING_SCREEN_BLOCKS) {
    if ((loadScreenFlags & block.flag) !== 0) {
      screens.push({ kind: block.kind, data: take(block.size, `${block.kind} loading screen`) });
    }
  }

  const banks = [];
  for (const bank of NEX_BANK_ORDER) {
    if (bankFlags[bank] !== 1) continue;
    banks.push({ bank, data: take(0x4000, `16K bank ${bank}`) });
  }
  return { header, banks, ...(palette ? { palette } : {}), ...(screens.length ? { screens } : {}) };
}

/**
 * Build a `.nex` V1.2 image containing the given 16 KiB banks (M2 writes no loading
 * screens/palette; load-screen flags are 0x80 = "no palette block").
 */
export function writeNex(image) {
  if (!image || typeof image !== "object") fail("writeNex requires an image object");
  const {
    banks: inputBanks,
    pc,
    sp = 0xff00,
    border = 7,
    ramRequired = 1,
    entryBank = 0,
    preserveNextRegs = false,
    requiredCore = { major: 0, minor: 0, subminor: 0 },
    loadScreenFlags = 0x80,
  } = image;
  if (!Number.isInteger(pc) || pc < 0 || pc > 0xffff) fail(`pc must be 0..0xFFFF, got ${JSON.stringify(pc)}`);
  if (!Number.isInteger(sp) || sp < 0 || sp > 0xffff) fail(`sp must be 0..0xFFFF, got ${JSON.stringify(sp)}`);
  if (!Number.isInteger(border) || border < 0 || border > 7) {
    fail(`border must be 0..7, got ${JSON.stringify(border)}`);
  }
  if (ramRequired !== 0 && ramRequired !== 1) {
    fail(`ramRequired must be 0 or 1, got ${JSON.stringify(ramRequired)}`);
  }
  if (!Number.isInteger(entryBank) || entryBank < 0 || entryBank >= NEX_MAX_BANKS) {
    fail(`entryBank must be 0..${NEX_MAX_BANKS - 1}, got ${JSON.stringify(entryBank)}`);
  }
  if (!Array.isArray(inputBanks)) fail("banks must be an array");
  const bankMap = new Map();
  for (const entry of inputBanks) {
    if (!entry || typeof entry !== "object") fail("each bank entry must be { bank, data }");
    const { bank } = entry;
    if (!Number.isInteger(bank) || bank < 0 || bank >= NEX_MAX_BANKS) {
      fail(`bank must be 0..${NEX_MAX_BANKS - 1}, got ${JSON.stringify(bank)}`);
    }
    if (bankMap.has(bank)) fail(`duplicate bank ${bank}`);
    const data = toBytes(entry.data, `bank ${bank} data`);
    if (data.length > 0x4000) fail(`bank ${bank} data is ${data.length} bytes (max 16384)`);
    bankMap.set(bank, data);
  }
  if (loadScreenFlags !== 0x80) {
    fail("writeNex currently emits no loading screens/palette (loadScreenFlags must be 0x80)");
  }

  const header = new Uint8Array(NEX_HEADER_SIZE);
  for (let i = 0; i < 4; i += 1) header[i] = NEX_SIGNATURE.charCodeAt(i);
  for (let i = 0; i < 4; i += 1) header[4 + i] = NEX_WRITE_VERSION.charCodeAt(i);
  header[8] = ramRequired;
  header[9] = bankMap.size;
  header[10] = loadScreenFlags;
  header[11] = border;
  setU16(header, 12, sp);
  setU16(header, 14, pc);
  setU16(header, 16, 0);
  for (const bank of bankMap.keys()) header[18 + bank] = 1;
  header[134] = preserveNextRegs ? 1 : 0;
  header[135] = requiredCore.major & 0xff;
  header[136] = requiredCore.minor & 0xff;
  header[137] = requiredCore.subminor & 0xff;
  header[139] = entryBank;
  setU16(header, 140, 0);

  const ordered = NEX_BANK_ORDER.filter((bank) => bankMap.has(bank));
  const out = new Uint8Array(NEX_HEADER_SIZE + ordered.length * 0x4000);
  out.set(header, 0);
  let offset = NEX_HEADER_SIZE;
  for (const bank of ordered) {
    const data = bankMap.get(bank);
    out.set(data, offset);
    offset += 0x4000;
  }
  return out;
}
