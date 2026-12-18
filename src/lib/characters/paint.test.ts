import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodePng } from '../../../scripts/characters/png.mjs';
import { ATLAS_HEIGHT, ATLAS_LAYOUT, ATLAS_WIDTH } from './atlas';
import { HABBO_DIR, LEGACY_PEOPLE_DIR, demoLook } from './assemble.fixture';
import {
  CLOTH_CELL_NAMES,
  FACE_COLORS,
  PixelCanvas,
  faceGrid,
  freckleShade,
  lipLightShade,
  noseShade,
  paintAtlas,
  paintFace,
  paintPattern,
  parseHex,
  readCell,
  wearsStache
} from './paint';
import { BROW_STYLES, EYE_STYLES, MOUTH_STYLES, NOSE_STYLES } from './types';
import type { Face, FaceExtra, Look, SlimIndex } from './types';

const SLIM: SlimIndex = JSON.parse(readFileSync(`${HABBO_DIR}/parts/index.slim.json`, 'utf8'));

/** The atlas PNG embedded in a legacy person glb (128 x 128, top row first). */
function legacyAtlas(key: string): { width: number; height: number; data: Uint8Array } {
  const file = readFileSync(`${LEGACY_PEOPLE_DIR}/people/${key}.glb`);
  const jsonLength = file.readUInt32LE(12);
  const json = JSON.parse(file.subarray(20, 20 + jsonLength).toString('utf8')) as {
    images: { bufferView: number }[];
    bufferViews: { byteOffset?: number; byteLength: number }[];
  };
  const binOffset = 20 + jsonLength + 8;
  const view = json.bufferViews[json.images[0].bufferView];
  const start = binOffset + (view.byteOffset ?? 0);
  return decodePng(file.subarray(start, start + view.byteLength));
}

function faceOf(
  brows: { style: Face['brows']['style']; color: string },
  eye: string,
  mouth: { style: Face['mouth']['style']; color: string },
  extras: FaceExtra[] = []
): Face {
  return {
    eyes: { style: 'round', color: eye },
    brows,
    mouth,
    nose: 'small',
    extras
  };
}

const SKIN = '#e8b592';
const SKIN_O = '#dda882';
const SKIN_T = '#c08a63';
const SKIN_P = '#d09e73';

const straight = (color: string) => ({ style: 'straight' as const, color });
const smile = (color: string) => ({ style: 'smile' as const, color });

/**
 * The 12 legacy people and the guest, from LOOKS and palette.py of export.py. The legacy painter
 * draws the straight brows and the moustache stripe in the hair colour (`brows.color` here; the
 * migration files set it to the same colour), the mouth and eye colours are the look's own.
 */
const LEGACY_FACES: Record<string, { skin: string; face: Face; stache?: string }> = {
  lorenzo: { skin: SKIN_O, face: faceOf(straight('#3a2a23'), '#2c201b', smile('#9a4b3c')) },
  matteo: { skin: SKIN, face: faceOf(straight('#4d3427'), '#3b2a20', smile('#9a4b3c')) },
  chiara: {
    skin: SKIN,
    face: faceOf(
      { style: 'thin', color: '#6b4a36' },
      '#4e6b3a',
      { style: 'full', color: '#c06e6c' },
      ['blush', 'lashes-long']
    )
  },
  francesco: { skin: SKIN, face: faceOf(straight('#2c2326'), '#211a1c', smile('#8a4a40')) },
  // Vladimiro's beard turns the stripe off (`stache=False`)
  vladimiro: { skin: SKIN_O, face: faceOf(straight('#7c5638'), '#3a2a20', smile('#8f4a3a')) },
  elia: { skin: SKIN, face: faceOf(straight('#2c201b'), '#211814', smile('#9a4b3c')) },
  marco: { skin: SKIN, face: faceOf(straight('#6b4e33'), '#483323', smile('#8f4a3a')) },
  andrea: {
    skin: SKIN_O,
    face: faceOf(straight('#241a14'), '#5a4630', smile('#8f4a3a')),
    stache: '#241a14'
  },
  taha: {
    skin: SKIN_T,
    face: faceOf(straight('#221c1e'), '#191416', smile('#6e3a2e')),
    stache: '#221c1e'
  },
  desensi: {
    skin: SKIN,
    face: faceOf(straight('#4a392c'), '#3b2d23', smile('#7c4d39')),
    stache: '#4a392c'
  },
  pontarelli: {
    skin: SKIN_P,
    face: faceOf(straight('#87847f'), '#3a2c22', smile('#8a5444')),
    stache: '#87847f'
  },
  saverio: {
    skin: SKIN,
    face: faceOf(straight('#30231d'), '#241a16', smile('#7c4d39')),
    stache: '#30231d'
  },
  // The guest has eyes only: no brows, no nose, no mouth
  guest: {
    skin: SKIN,
    face: {
      eyes: { style: 'round', color: '#3c444c' },
      brows: { style: 'none', color: '#3c444c' },
      mouth: { style: 'none', color: '#3c444c' },
      nose: 'none'
    }
  }
};

describe('face painter parity with the legacy atlas', () => {
  for (const [key, spec] of Object.entries(LEGACY_FACES)) {
    it(`paints ${key}'s face cell texel for texel like the hand-built atlas`, () => {
      const legacy = legacyAtlas(key);
      expect(legacy.width).toBe(128);
      const canvas = new PixelCanvas();
      paintFace(canvas, spec.face, spec.skin, { stache: spec.stache ?? null });
      const cell = ATLAS_LAYOUT.top.face;
      let different = 0;
      for (let y = cell[1]; y < cell[3]; y += 1) {
        for (let x = cell[0]; x < cell[2]; x += 1) {
          const mine = canvas.get(x, y);
          // legacy rows run top first in a 128-row image
          const index = ((legacy.height - 1 - y) * legacy.width + x) * 4;
          for (let channel = 0; channel < 4; channel += 1) {
            if (mine[channel] !== legacy.data[index + channel]) {
              different += 1;
              break;
            }
          }
        }
      }
      expect(different).toBe(0);
    });
  }
});

describe('faceGrid', () => {
  const base: Face = faceOf({ style: 'straight', color: '#222222' }, '#222222', {
    style: 'smile',
    color: '#aa5544'
  });
  const mirror = (row: string) => [...row].reverse().join('');

  it('is an 8 x 16 grid, row 0 at the bottom', () => {
    const grid = faceGrid(base);
    expect(grid).toHaveLength(16);
    expect(grid.every((row) => row.length === 8)).toBe(true);
    expect(grid[2]).toBe('...mm...');
    expect(grid[9]).toBe('.bb..bb.');
  });

  it('drops the brows under glasses that hide them', () => {
    expect(faceGrid(base, { hideBrows: true }).join('')).not.toMatch(/[bB]/);
    expect(faceGrid({ ...base, brows: { style: 'none', color: '#222222' } }).join('')).not.toMatch(/[bB]/);
  });

  it('keeps every combination symmetric around the middle', () => {
    const extrasSets: FaceExtra[][] = [[], ['blush', 'lashes-long'], ['lashes', 'freckles']];
    for (const nose of NOSE_STYLES) {
      for (const eyes of EYE_STYLES) {
        for (const brows of BROW_STYLES) {
          for (const mouth of MOUTH_STYLES) {
            for (const extras of extrasSets) {
              const grid = faceGrid(
                {
                  eyes: { style: eyes, color: '#222222' },
                  brows: { style: brows, color: '#222222' },
                  mouth: { style: mouth, color: '#aa5544' },
                  nose,
                  extras
                },
                { stache: '#111111' }
              );
              for (const row of grid) {
                expect(mirror(row), `${nose} ${eyes} ${brows} ${mouth} ${extras.join()}`).toBe(row);
              }
            }
          }
        }
      }
    }
  });

  it('only the beauty mark is lopsided', () => {
    const grid = faceGrid({ ...base, extras: ['beauty-mark'] });
    expect(grid.filter((row) => mirror(row) !== row)).toHaveLength(1);
    expect(grid.join('')).toContain('d');
  });

  it('paints the legacy extras', () => {
    const grid = faceGrid({ ...base, extras: ['lashes'] });
    expect(grid[8][1]).toBe('k');
    expect(grid[8][0]).toBe('.');
    expect(faceGrid({ ...base, extras: ['lashes-long'] })[8][0]).toBe('k');
    expect(faceGrid({ ...base, extras: ['blush'] })[4][0]).toBe('l');
    expect(faceGrid(base, { stache: '#111111' })[4].slice(3, 5)).toBe('ss');
  });

  it('draws the brows one row above the eye and never over it', () => {
    for (const eyes of EYE_STYLES) {
      for (const brows of ['straight', 'thin', 'thick'] as const) {
        const grid = faceGrid({ ...base, eyes: { style: eyes, color: '#222222' }, brows: { style: brows, color: '#333333' } });
        const eyeRows = grid.flatMap((row, y) => (/[pw]/.test(row) ? [y] : []));
        const browRows = grid.flatMap((row, y) => (/[bB]/.test(row) ? [y] : []));
        expect(browRows.length, `${eyes} ${brows}`).toBeGreaterThan(0);
        expect(Math.min(...browRows), `${eyes} ${brows}`).toBeGreaterThan(Math.max(...eyeRows));
      }
    }
    // thick brows have three rows, straight two, thin one
    const rows = (style: 'straight' | 'thin' | 'thick') =>
      faceGrid({ ...base, brows: { style, color: '#333333' } }).filter((row) => /[bB]/.test(row)).length;
    expect([rows('thin'), rows('straight'), rows('thick')]).toEqual([1, 2, 3]);
  });

  it('gives each eye style its own height', () => {
    const height = (style: 'round' | 'narrow' | 'wide') =>
      faceGrid({ ...base, eyes: { style, color: '#222222' } }).filter((row) => /[pw]/.test(row)).length;
    expect([height('narrow'), height('round'), height('wide')]).toEqual([2, 3, 4]);
  });

  it('puts the lash flick on the top row of every eye style', () => {
    for (const eyes of EYE_STYLES) {
      const grid = faceGrid({ ...base, eyes: { style: eyes, color: '#222222' }, extras: ['lashes-long'] });
      const top = Math.max(...grid.flatMap((row, y) => (/[pw]/.test(row) ? [y] : [])));
      // the flick replaces the white of the outer corner and extends one pixel beyond it
      expect(grid[top].slice(0, 3)).toBe('kkp');
      expect(grid[top].slice(5)).toBe('pkk');
    }
  });

  it('has a wide nose broader than the small one and none without', () => {
    const count = (nose: 'none' | 'small' | 'wide') =>
      faceGrid({ ...base, nose }).join('').split('n').length - 1;
    expect([count('none'), count('small'), count('wide')]).toEqual([0, 4, 6]);
  });

  it('draws each mouth style differently and nothing for none', () => {
    const mouths = MOUTH_STYLES.map((style) => faceGrid({ ...base, mouth: { style, color: '#aa5544' } }).slice(0, 4).join('/'));
    expect(new Set(mouths).size).toBe(MOUTH_STYLES.length);
    expect(faceGrid({ ...base, mouth: { style: 'none', color: '#aa5544' } }).slice(0, 4).join('')).toBe('.'.repeat(32));
    // the grin shows a row of teeth between dark corners
    expect(faceGrid({ ...base, mouth: { style: 'grin', color: '#aa5544' } }).slice(0, 4).join('/')).toContain('t');
    // the full lip keeps its pale centre
    expect(faceGrid({ ...base, mouth: { style: 'full', color: '#aa5544' } })[1]).toBe('...rr...');
  });

  it('never paints freckles or the beauty mark over another feature', () => {
    for (const mouth of MOUTH_STYLES) {
      for (const nose of NOSE_STYLES) {
        for (const eyes of EYE_STYLES) {
          const plain = faceGrid({ ...base, mouth: { style: mouth, color: '#aa5544' }, nose, eyes: { style: eyes, color: '#222222' }, extras: ['blush', 'lashes-long'] });
          const marked = faceGrid({ ...base, mouth: { style: mouth, color: '#aa5544' }, nose, eyes: { style: eyes, color: '#222222' }, extras: ['blush', 'lashes-long', 'freckles', 'beauty-mark'] });
          plain.forEach((row, y) => {
            [...row].forEach((ch, x) => {
              if (marked[y][x] !== ch) {
                expect(ch, `${mouth} ${nose} ${eyes} at ${x},${y}`).toBe('.');
              }
            });
          });
        }
      }
    }
  });

  it('places freckles on both cheeks and keeps them off the eyes and the nose', () => {
    const grid = faceGrid({ ...base, extras: ['freckles'] });
    const dots = grid.flatMap((row, y) => [...row].flatMap((ch, x) => (ch === 'f' ? [[x, y]] : [])));
    expect(dots.length).toBe(6);
    for (const [x, y] of dots) {
      expect(y).toBeLessThan(6);
      expect(x === 1 || x === 2 || x === 5 || x === 6).toBe(true);
    }
  });
});

describe('face colours', () => {
  it('derives the pale lip from the mouth colour, with Chiara\'s rose kept exact', () => {
    expect(lipLightShade('#c06e6c')).toBe('#d99893');
    const light = parseHex(lipLightShade('#8a4a40'));
    const plain = parseHex('#8a4a40');
    expect(light.every((value, index) => value > plain[index])).toBe(true);
  });

  it('paints freckles darker than every legacy skin, and the nose from the skin', () => {
    for (const skin of ['#f6d2b4', '#e8b592', '#dda882', '#c08a63', '#9a5f45', '#4a2f22']) {
      const dot = parseHex(freckleShade(skin));
      const base = parseHex(skin);
      expect(dot[0] + dot[1] + dot[2]).toBeLessThan(base[0] + base[1] + base[2]);
    }
  });

  it('paints the colours a look asks for into the face cell', () => {
    const face: Face = {
      eyes: { style: 'wide', color: '#123456' },
      brows: { style: 'thick', color: '#654321' },
      mouth: { style: 'grin', color: '#7a2230' },
      nose: 'wide',
      extras: ['freckles', 'beauty-mark']
    };
    const canvas = new PixelCanvas();
    paintFace(canvas, face, '#e8b592');
    const cell = ATLAS_LAYOUT.top.face;
    const rgb = (value: string) => parseHex(value);
    const at = (col: number, row: number) => canvas.get(cell[0] + col * 4, cell[1] + row * 4).slice(0, 3);
    expect(at(2, 7)).toEqual(rgb('#123456'));
    expect(at(1, 11)).toEqual(rgb('#654321'));
    expect(at(3, 2)).toEqual(rgb(FACE_COLORS.teeth));
    expect(at(2, 4)).toEqual(rgb(noseShade('#e8b592')));
    expect(at(1, 4)).toEqual(rgb(freckleShade('#e8b592')));
    expect(at(0, 0)).toEqual(rgb('#e8b592'));
  });
});

describe('noseShade', () => {
  it('matches the legacy shades and darkens any other skin a little', () => {
    expect(noseShade('#e8b592')).toBe('#dda882');
    expect(noseShade('#C08A63')).toBe('#c08a63');
    const custom = parseHex(noseShade('#f1d5c0'));
    const plain = parseHex('#f1d5c0');
    expect(custom[0]).toBeLessThan(plain[0]);
    expect(custom[1]).toBeLessThan(plain[1]);
  });
});

describe('PixelCanvas', () => {
  it('counts y from the bottom and stores rows top first', () => {
    const canvas = new PixelCanvas(4, 4);
    canvas.set(1, 0, [1, 2, 3]);
    expect([...canvas.data.slice((3 * 4 + 1) * 4, (3 * 4 + 1) * 4 + 4)]).toEqual([1, 2, 3, 255]);
    expect(canvas.get(1, 0)).toEqual([1, 2, 3, 255]);
    canvas.set(9, 9, [9, 9, 9]);
  });

  it('starts opaque white like the legacy canvas', () => {
    const canvas = new PixelCanvas();
    expect(canvas.width).toBe(ATLAS_WIDTH);
    expect(canvas.height).toBe(ATLAS_HEIGHT);
    expect(canvas.get(5, 300)).toEqual([255, 255, 255, 255]);
  });
});

describe('patterns', () => {
  it('fills a cell with the base colour for plain and with stripes for stripes-h', () => {
    const canvas = new PixelCanvas();
    const cell = ATLAS_LAYOUT.top['torso-front'];
    paintPattern(canvas, 'plain', cell, '#336699', '#ffffff');
    const plain = readCell(canvas, cell).flat();
    expect(new Set(plain.map((px) => px.join(','))).size).toBe(1);
    paintPattern(canvas, 'stripes-h', cell, '#336699', '#ffffff');
    const stripes = new Set(readCell(canvas, cell).flat().map((px) => px.join(',')));
    expect(stripes.size).toBe(2);
  });

  it('paints unported patterns plain so a cell is never left unpainted', () => {
    const canvas = new PixelCanvas();
    const cell = ATLAS_LAYOUT.top.sleeve;
    paintPattern(canvas, 'plaid', cell, '#336699', '#ffffff');
    expect(new Set(readCell(canvas, cell).flat().map((px) => px.join(','))).size).toBe(1);
  });
});

describe('paintAtlas', () => {
  it('paints the face in band 1 and leaves bands 2 and 3 unpainted for a plain tee', () => {
    const image = paintAtlas(demoLook(), SLIM);
    const canvas = Object.assign(new PixelCanvas(), { data: image.data });
    const face = readCell(canvas, ATLAS_LAYOUT.top.face).flat();
    expect(new Set(face.map((px) => px.join(','))).size).toBeGreaterThan(3);
    expect(readCell(canvas, ATLAS_LAYOUT.outer['torso-front']).flat()[0]).toEqual([255, 255, 255, 255]);
    // a tee that lists the plain pattern gets its cloth cells painted in the main colour
    const cloth = readCell(canvas, ATLAS_LAYOUT.top['torso-front']).flat()[0];
    expect(cloth.slice(0, 3)).toEqual(parseHex('#8e8f91'));
  });

  it('paints every cloth cell of the top band', () => {
    const image = paintAtlas(demoLook(), SLIM);
    const canvas = Object.assign(new PixelCanvas(), { data: image.data });
    for (const name of CLOTH_CELL_NAMES) {
      const px = readCell(canvas, ATLAS_LAYOUT.top[name]).flat()[0];
      expect(px.slice(0, 3)).toEqual(parseHex('#8e8f91'));
    }
  });

  it('hides the brows when an eyewear part hides them and detects a worn moustache', () => {
    const glasses = {
      id: 'round-specs',
      name: 'Round specs',
      category: 'eyewear' as const,
      slots: ['eyewear' as const],
      hides: ['brows'],
      channels: {},
      tris: { seated: 0, stand: 0 }
    };
    const index: SlimIndex = { ...SLIM, parts: { ...SLIM.parts, 'round-specs': glasses } };
    const look: Look = demoLook({ wear: { ...demoLook().wear, eyewear: { id: 'round-specs' } } });
    const withGlasses = paintAtlas(look, index);
    const without = paintAtlas(demoLook(), SLIM);
    expect([...withGlasses.data]).not.toEqual([...without.data]);
    expect(wearsStache(look, index)).toBe(false);
    expect(wearsStache(demoLook({ wear: { moustache: { id: 'x' } } as Look['wear'] }), SLIM)).toBe(true);
  });
});
