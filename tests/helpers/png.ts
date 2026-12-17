/** A real 8-bit RGBA PNG of a given size, made with node:zlib (for the sprite upload tests). */
import { crc32, deflateSync } from 'node:zlib';

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const body = out.subarray(4, 8 + data.length);
  view.setUint32(8 + data.length, crc32(body) >>> 0);
  return out;
}

export interface PngOptions {
  /** Pixel rows the data holds when it is not the height of the header (a lying header). */
  rows?: number;
  colorType?: number;
}

export function makePng(width: number, height: number, options: PngOptions = {}): Uint8Array {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 8;
  header[9] = options.colorType ?? 6;
  const rows = options.rows ?? height;
  // Every row: filter byte 0 and mostly transparent pixels with a few coloured ones (it compresses like a sprite).
  const raw = new Uint8Array(rows * (1 + width * 4));
  for (let y = 0; y < rows; y += 1) {
    const at = y * (1 + width * 4);
    for (let x = 0; x < Math.min(width, 40); x += 1) {
      raw[at + 1 + x * 4] = 200;
      raw[at + 1 + x * 4 + 3] = 255;
    }
  }
  const parts = [
    Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', new Uint8Array(deflateSync(raw))),
    chunk('IEND', new Uint8Array(0))
  ];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
