import { describe, expect, it } from 'vitest';
import { parseAtlas, thumbStyle } from './thumbs';

const manifest = { version: 1, size: 128, columns: 2, width: 256, height: 128, hash: 'abc123', thumbs: { a: [0, 0], b: [128, 0] } };

describe('thumbnail atlas', () => {
  it('parses what the script writes and rejects broken files', () => {
    expect(parseAtlas(manifest)?.thumbs.b).toEqual([128, 0]);
    expect(parseAtlas(null)).toBeNull();
    expect(parseAtlas({ ...manifest, version: 2 })).toBeNull();
    expect(parseAtlas({ ...manifest, thumbs: { a: [200, 0] } })).toBeNull();
    expect(parseAtlas({ ...manifest, thumbs: { a: [0] } })).toBeNull();
  });

  it('cuts a cell out of the atlas at the shown size', () => {
    const atlas = parseAtlas(manifest);
    const style = thumbStyle(atlas, 'b', 64);
    expect(style).toContain('thumbs.png?v=abc123');
    expect(style).toContain('background-size:128px 64px');
    expect(style).toContain('background-position:-64px -0px');
  });

  it('has no style for a part without a cell, or without an atlas', () => {
    expect(thumbStyle(parseAtlas(manifest), 'c', 64)).toBeNull();
    expect(thumbStyle(parseAtlas(manifest), 'constructor', 64)).toBeNull();
    expect(thumbStyle(null, 'a', 64)).toBeNull();
  });
});
