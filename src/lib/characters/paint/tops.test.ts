import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HABBO_DIR } from '../assemble.fixture';
import { ATLAS_LAYOUT } from '../atlas';
import { paintAtlas, readCell } from '../paint';
import type { Look, SlimIndex } from '../types';

const SLIM: SlimIndex = JSON.parse(readFileSync(`${HABBO_DIR}/parts/index.slim.json`, 'utf8'));
const BASE: Look = JSON.parse(readFileSync('characters/room310/matteo.json', 'utf8'));

function wearing(top: Look['wear']['top']): Look {
  return { ...BASE, wear: { ...BASE.wear, top, outer: undefined } };
}

const cell = (look: Look, name: keyof typeof ATLAS_LAYOUT.top) => readCell(paintAtlas(look, SLIM), ATLAS_LAYOUT.top[name]);
const hex = (texel: number[]) => texel.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('');

describe('variety top painters', () => {
  it('Breton stripes default to navy and cream, 4 texel rows each', () => {
    const rows = cell(wearing({ id: 'breton-stripes', pattern: { id: 'stripes-h' } }), 'torso-front');
    expect(hex(rows[0][10])).toBe('ece6d6');
    expect(hex(rows[4][10])).toBe('1f3358');
    expect(hex(rows[8][10])).toBe('ece6d6');
  });

  it('Breton stripes keep the pattern colour b when the look gives one', () => {
    const look = wearing({ id: 'breton-stripes', pattern: { id: 'stripes-h', colors: { a: '#ffffff', b: '#aa0000' } } });
    expect(hex(cell(look, 'torso-front')[4][10])).toBe('aa0000');
  });

  it('paints a chest stripe on the polo and nothing on the plain ground rows', () => {
    const rows = cell(wearing({ id: 'polo-stripe' }), 'torso-front');
    expect(hex(rows[35][20])).toBe('e8e2cf');
    expect(hex(rows[5][20])).toBe('2f4f3e');
  });

  it('paints the same floral print every time, blossoms in the flower colour', () => {
    const a = cell(wearing({ id: 'shirt-hawaii' }), 'torso-front');
    const b = cell(wearing({ id: 'shirt-hawaii' }), 'torso-front');
    expect(a).toEqual(b);
    const colours = new Set(a.flat().map((texel) => hex(texel)));
    expect(colours).toContain('f0a3b2');
    expect(colours).toContain('f4d35e');
    expect(colours).toContain('7fc27a');
    expect(colours).toContain('1f6f78');
  });

  it('paints cable columns: a light cable between two darker valleys, twisting by one texel every five rows', () => {
    const rows = cell(wearing({ id: 'sweater-cable' }), 'torso-front');
    const base = hex(rows[0][12]);
    expect(base).toBe('d9cfb8');
    const light = hex(rows[0][4]);
    expect(light).not.toBe(base);
    expect(hex(rows[0][0])).not.toBe(base);
    // five rows up the pattern is shifted one texel, so the light cable starts a texel to the left
    expect(hex(rows[5][3])).toBe(light);
  });
});
