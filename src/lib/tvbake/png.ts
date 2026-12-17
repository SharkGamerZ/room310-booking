/**
 * Checks of an uploaded sprite PNG (worker/tv-sprites.ts): it must be a real 8-bit RGBA PNG of exactly the size
 * of its atlas. Pure functions on bytes; the pixel data is inflated only to prove it is as large as the header
 * says (`checkPixels`), nothing is decoded further.
 */
import { MAX_PNG_BYTES, expectedSize, type BakeKind } from './geometry';

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export type PngCheck = { ok: true; width: number; height: number } | { ok: false; reason: string };

const u32 = (bytes: Uint8Array, at: number): number =>
  ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;

/** Signature, header (size, 8-bit RGBA, no interlace), chunk walk to IEND. Cheap: no inflate. */
export function checkPngHeader(bytes: Uint8Array, kind: BakeKind): PngCheck {
  if (bytes.length > MAX_PNG_BYTES[kind]) return { ok: false, reason: 'too_large' };
  if (bytes.length < 8 + 25 + 12) return { ok: false, reason: 'not_png' };
  for (let i = 0; i < SIGNATURE.length; i += 1) if (bytes[i] !== SIGNATURE[i]) return { ok: false, reason: 'not_png' };
  // IHDR must come first: length 13, then the width and height at fixed places.
  if (u32(bytes, 8) !== 13 || String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]) !== 'IHDR') {
    return { ok: false, reason: 'not_png' };
  }
  const width = u32(bytes, 16);
  const height = u32(bytes, 20);
  const [wantW, wantH] = expectedSize(kind);
  if (width !== wantW || height !== wantH) return { ok: false, reason: 'wrong_size' };
  if (bytes[24] !== 8 || bytes[25] !== 6 || bytes[28] !== 0) return { ok: false, reason: 'wrong_format' };
  // Walk the chunks: at least one IDAT, IEND last, nothing after it.
  let at = 8;
  let idat = false;
  let ended = false;
  while (at + 12 <= bytes.length) {
    const length = u32(bytes, at);
    const name = String.fromCharCode(bytes[at + 4], bytes[at + 5], bytes[at + 6], bytes[at + 7]);
    const next = at + 12 + length;
    if (next > bytes.length) return { ok: false, reason: 'not_png' };
    if (name === 'IDAT') idat = true;
    at = next;
    if (name === 'IEND') {
      ended = true;
      break;
    }
  }
  if (!ended || !idat || at !== bytes.length) return { ok: false, reason: 'not_png' };
  return { ok: true, width, height };
}

/** The IDAT chunks joined: the zlib stream of the pixels. */
export function idatStream(bytes: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [];
  let at = 8;
  while (at + 12 <= bytes.length) {
    const length = u32(bytes, at);
    const name = String.fromCharCode(bytes[at + 4], bytes[at + 5], bytes[at + 6], bytes[at + 7]);
    if (name === 'IDAT') parts.push(bytes.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/**
 * The pixel data inflates to exactly one filter byte plus 4 bytes per pixel for every row: proof that the
 * header does not lie about the size. Needs DecompressionStream (Workers and current browsers have it).
 */
export async function checkPixels(bytes: Uint8Array, width: number, height: number): Promise<boolean> {
  const wanted = height * (1 + width * 4);
  try {
    const stream = new Blob([idatStream(bytes) as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
    const reader = stream.getReader();
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > wanted) {
        await reader.cancel();
        return false;
      }
    }
    return total === wanted;
  } catch {
    return false;
  }
}

/** Full check: header first (cheap), then the inflate. */
export async function checkBakePng(bytes: Uint8Array, kind: BakeKind): Promise<PngCheck> {
  const header = checkPngHeader(bytes, kind);
  if (!header.ok) return header;
  return (await checkPixels(bytes, header.width, header.height)) ? header : { ok: false, reason: 'bad_pixels' };
}
