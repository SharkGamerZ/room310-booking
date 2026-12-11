import { describe, expect, it } from 'vitest';
import {
  BOARD_HEIGHT,
  BOARD_MAX_BYTES,
  BOARD_WIDTH,
  base64ToBytes,
  bytesToBase64,
  inspectBoardImage
} from '../worker/whiteboard';

function ascii(text: string): number[] {
  return [...text].map((char) => char.charCodeAt(0));
}

function png(width: number, height: number, extra = 0): Uint8Array {
  const be = (value: number) => [
    (value >>> 24) & 255,
    (value >>> 16) & 255,
    (value >>> 8) & 255,
    value & 255
  ];
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0, 0, 0, 13, ...ascii('IHDR'), ...be(width), ...be(height), 8, 6, 0, 0, 0,
    ...new Array<number>(extra).fill(0)
  ]);
}

function webpLossy(width: number, height: number): Uint8Array {
  return new Uint8Array([
    ...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP'), ...ascii('VP8 '), 0, 0, 0, 0,
    0, 0, 0, 0x9d, 0x01, 0x2a,
    width & 255, (width >> 8) & 0x3f, height & 255, (height >> 8) & 0x3f
  ]);
}

function webpLossless(width: number, height: number): Uint8Array {
  const bits = (width - 1) | ((height - 1) << 14);
  return new Uint8Array([
    ...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP'), ...ascii('VP8L'), 0, 0, 0, 0,
    0x2f, bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, (bits >>> 24) & 255,
    0, 0, 0, 0, 0, 0, 0, 0
  ]);
}

function webpExtended(width: number, height: number): Uint8Array {
  const w = width - 1;
  const h = height - 1;
  return new Uint8Array([
    ...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP'), ...ascii('VP8X'), 10, 0, 0, 0,
    0, 0, 0, 0,
    w & 255, (w >> 8) & 255, (w >> 16) & 255,
    h & 255, (h >> 8) & 255, (h >> 16) & 255
  ]);
}

describe('inspectBoardImage', () => {
  it('accepts a PNG at the board size', () => {
    const result = inspectBoardImage(png(BOARD_WIDTH, BOARD_HEIGHT));
    expect(result).toEqual({
      ok: true,
      mime: 'image/png',
      width: BOARD_WIDTH,
      height: BOARD_HEIGHT
    });
  });

  it('accepts lossy, lossless and extended WebP at the board size', () => {
    for (const make of [webpLossy, webpLossless, webpExtended]) {
      const result = inspectBoardImage(make(BOARD_WIDTH, BOARD_HEIGHT));
      expect(result).toMatchObject({ ok: true, mime: 'image/webp' });
    }
  });

  it('rejects an empty body', () => {
    expect(inspectBoardImage(new Uint8Array())).toMatchObject({ ok: false, code: 'empty' });
  });

  it('rejects a file over the size cap', () => {
    const big = png(BOARD_WIDTH, BOARD_HEIGHT, BOARD_MAX_BYTES);
    expect(inspectBoardImage(big)).toMatchObject({ ok: false, code: 'too_big' });
  });

  it('accepts a file exactly at the size cap', () => {
    const head = png(BOARD_WIDTH, BOARD_HEIGHT);
    const exact = png(BOARD_WIDTH, BOARD_HEIGHT, BOARD_MAX_BYTES - head.length);
    expect(exact.length).toBe(BOARD_MAX_BYTES);
    expect(inspectBoardImage(exact)).toMatchObject({ ok: true });
  });

  it('rejects other file types, whatever the client says', () => {
    const gif = new Uint8Array([...ascii('GIF89a'), ...new Array<number>(40).fill(1)]);
    expect(inspectBoardImage(gif)).toMatchObject({ ok: false, code: 'bad_type' });
    const text = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(inspectBoardImage(text)).toMatchObject({ ok: false, code: 'bad_type' });
  });

  it('rejects a truncated PNG header', () => {
    expect(inspectBoardImage(png(BOARD_WIDTH, BOARD_HEIGHT).subarray(0, 18))).toMatchObject({
      ok: false,
      code: 'bad_type'
    });
  });

  it('rejects the wrong pixel size', () => {
    expect(inspectBoardImage(png(512, 330))).toMatchObject({ ok: false, code: 'bad_size' });
    expect(inspectBoardImage(png(BOARD_WIDTH, BOARD_WIDTH))).toMatchObject({
      ok: false,
      code: 'bad_size'
    });
    expect(inspectBoardImage(webpLossy(800, 600))).toMatchObject({ ok: false, code: 'bad_size' });
  });
});

describe('base64 helpers', () => {
  it('round-trips bytes, also across the chunk boundary', () => {
    const bytes = new Uint8Array(70000).map((_, i) => (i * 31) % 256);
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  });
});
