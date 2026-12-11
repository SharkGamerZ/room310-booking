export interface DecodedPng {
  width: number;
  height: number;
  /** Straight RGBA, width * height * 4 bytes. */
  data: Uint8Array;
}

export function decodePng(buffer: Buffer): DecodedPng;
export function encodePng(width: number, height: number, rgba: Uint8Array): Buffer;
