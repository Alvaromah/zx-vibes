export const NEX_SIGNATURE: string;
export const NEX_HEADER_SIZE: number;
export const NEX_VERSIONS: readonly string[];
export const NEX_WRITE_VERSION: string;
export const NEX_MAX_BANKS: number;
export const NEX_PALETTE_SIZE: number;
export const NEX_COPPER_SIZE: number;
export const NEX_LOADING_SCREEN_BLOCKS: readonly { flag: number; size: number; kind: string }[];
export const NEX_BANK_ORDER: readonly number[];
export interface NexRequiredCore { major: number; minor: number; subminor: number }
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
export interface NexBank { bank: number; data: Uint8Array<ArrayBuffer> }
export interface NexImage {
  header: NexHeader;
  banks: NexBank[];
  palette?: Uint8Array<ArrayBuffer>;
  screens?: { kind: string; data: Uint8Array<ArrayBuffer> }[];
}
export function readNex(input: Uint8Array | number[]): NexImage;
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
export function writeNex(image: WriteNexImage): Uint8Array<ArrayBuffer>;
