/**
 * Rules for the shared whiteboard image. Pure functions (the one database read,
 * latestBoardVersion, is a single query): the routes in index.ts call them and
 * the Vitest tests exercise them directly.
 *
 * The board is one picture for the whole room. It is stored at a fixed size
 * that matches the real board (152 x 98 cm), so the 3D room can map it onto
 * the board without stretching. Only PNG and WebP are accepted, and the file
 * is checked by its bytes, not by what the client says it is.
 */

import type { D1Database } from './env';

/** Pixel size of a saved board. 1024 / 660 = 1.5515, the board is 152 / 98 = 1.551. */
export const BOARD_WIDTH = 1024;
export const BOARD_HEIGHT = 660;

/** Largest accepted file. */
export const BOARD_MAX_BYTES = 256 * 1024;

/** How many saves the history keeps (the newest is the live board). */
export const BOARD_HISTORY = 20;

/** Request header with the board version (newest save id, 0 = nothing drawn yet) the client edited. */
export const BOARD_VERSION_HEADER = 'X-Board-Version';

/**
 * Read the edited version from the header. `undefined`: no header (an older client, last write wins);
 * `null`: present but not a whole number >= 0; a number: the version the drawing started from.
 */
export function parseBaseVersion(value: string | null | undefined): number | null | undefined {
  if (value === null || value === undefined || value.trim() === '') return undefined;
  if (!/^\d{1,15}$/.test(value.trim())) return null;
  return Number.parseInt(value.trim(), 10);
}

/**
 * The live board version for the office display: the newest save id, or null while nobody has drawn.
 * One indexed query (MAX of the primary key). An older database without the table counts as empty.
 */
export async function latestBoardVersion(db: D1Database): Promise<number | null> {
  try {
    const row = await db.prepare('SELECT MAX(id) AS id FROM whiteboard_saves').first<{ id: number | null }>();
    return row && typeof row.id === 'number' && row.id > 0 ? row.id : null;
  } catch {
    return null;
  }
}

export type BoardMime = 'image/png' | 'image/webp';

export type BoardCode = 'empty' | 'too_big' | 'bad_type' | 'bad_size';

export type BoardCheck =
  | { ok: true; mime: BoardMime; width: number; height: number }
  | { ok: false; code: BoardCode; reason: string };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function ascii(bytes: Uint8Array, start: number, text: string): boolean {
  if (bytes.length < start + text.length) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[start + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function u32be(bytes: Uint8Array, at: number): number {
  return (
    ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0
  );
}

function u16le(bytes: Uint8Array, at: number): number {
  return bytes[at] | (bytes[at + 1] << 8);
}

function u24le(bytes: Uint8Array, at: number): number {
  return bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16);
}

function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  for (let i = 0; i < PNG_SIGNATURE.length; i += 1) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return null;
  }
  if (!ascii(bytes, 12, 'IHDR')) return null;
  return { width: u32be(bytes, 16), height: u32be(bytes, 20) };
}

function webpSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 30) return null;
  if (!ascii(bytes, 0, 'RIFF') || !ascii(bytes, 8, 'WEBP')) return null;
  if (ascii(bytes, 12, 'VP8 ')) {
    // Lossy: 3 byte frame tag, 3 byte start code, then 14 bit sizes.
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
    return { width: u16le(bytes, 26) & 0x3fff, height: u16le(bytes, 28) & 0x3fff };
  }
  if (ascii(bytes, 12, 'VP8L')) {
    if (bytes[20] !== 0x2f) return null;
    const bits = (bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24)) >>> 0;
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (ascii(bytes, 12, 'VP8X')) {
    return { width: u24le(bytes, 24) + 1, height: u24le(bytes, 27) + 1 };
  }
  return null;
}

/** Check an uploaded board: not empty, small enough, a real PNG/WebP at the board size. */
export function inspectBoardImage(bytes: Uint8Array): BoardCheck {
  if (bytes.length === 0) {
    return { ok: false, code: 'empty', reason: 'The drawing is empty.' };
  }
  if (bytes.length > BOARD_MAX_BYTES) {
    return {
      ok: false,
      code: 'too_big',
      reason: `The drawing is too big (limit ${BOARD_MAX_BYTES / 1024} KB).`
    };
  }

  const png = pngSize(bytes);
  const webp = png ? null : webpSize(bytes);
  const size = png ?? webp;
  if (!size) {
    return { ok: false, code: 'bad_type', reason: 'The drawing must be a PNG or WebP image.' };
  }
  if (size.width !== BOARD_WIDTH || size.height !== BOARD_HEIGHT) {
    return {
      ok: false,
      code: 'bad_size',
      reason: `The drawing must be ${BOARD_WIDTH} x ${BOARD_HEIGHT} pixels.`
    };
  }
  return {
    ok: true,
    mime: png ? 'image/png' : 'image/webp',
    width: size.width,
    height: size.height
  };
}

export function bytesToBase64(bytes: Uint8Array): string {
  let text = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    text += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(text);
}

export function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const text = atob(value);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    bytes[i] = text.charCodeAt(i);
  }
  return bytes;
}
