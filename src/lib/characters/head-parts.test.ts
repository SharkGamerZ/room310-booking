import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Mesh, Vector3 } from 'three';
import { assembleCharacter } from './assemble';
import { HABBO_DIR, demoLook, nodeLibrary } from './assemble.fixture';
import { HEAD_JAW } from './body';
import { paintAtlas } from './paint';
import { BROW_STYLES, EYE_STYLES, HEAD_SHAPES, MOUTH_STYLES, NOSE_STYLES, type Look, type SlimIndex } from './types';

const SLIM: SlimIndex = JSON.parse(readFileSync(`${HABBO_DIR}/parts/index.slim.json`, 'utf8'));

describe('head parts (task T5)', () => {
  it('has one head part per head shape, none of them wearable', () => {
    for (const shape of HEAD_SHAPES) {
      const part = SLIM.parts[shape];
      expect(part, shape).toBeDefined();
      expect(part.category).toBe('head');
      expect(part.slots).toEqual([]);
      expect(part.channels.skin.family).toBe('skin');
      // the tri budget counts the standard head as the base of every look, so no shape may be bigger
      expect(part.tris.seated).toBeLessThanOrEqual(SLIM.baseTris.seated);
      expect(part.tris.stand).toBeLessThanOrEqual(SLIM.baseTris.stand);
    }
  });

  it('assembles every head shape in every pose without missing parts', async () => {
    const library = nodeLibrary();
    await library.ready();
    for (const head of HEAD_SHAPES) {
      for (const pose of ['seated', 'stand'] as const) {
        const look = demoLook({ body: { ...demoLook().body, head } });
        const person = await assembleCharacter(look, pose, library);
        expect(person.missing, `${head} ${pose}`).toEqual([]);
        person.dispose();
      }
    }
  });

  it('rounds the lower head corners by the jaw value: square is the widest at the chin, soft the narrowest', async () => {
    const library = nodeLibrary();
    await library.ready();
    const chinWidth: Record<string, number> = {};
    for (const head of HEAD_SHAPES) {
      const person = await assembleCharacter(demoLook({ body: { ...demoLook().body, head } }), 'seated', library);
      const headNode = person.root.children.find((child) => child.name === 'head')!;
      // vertices of the head block within 0.6 cm of its lowest point: the flat underside of the jaw
      let widest = 0;
      const point = new Vector3();
      headNode.traverse((object) => {
        const mesh = object as Mesh;
        // the skin mesh only: the face decal sits higher up and is narrower
        if (!mesh.isMesh || mesh.name !== head || !(mesh.material as { name: string }).name.startsWith('habbo-skin')) return;
        const position = mesh.geometry.getAttribute('position');
        let lowest = Infinity;
        for (let i = 0; i < position.count; i += 1) lowest = Math.min(lowest, position.getY(i));
        for (let i = 0; i < position.count; i += 1) {
          point.fromBufferAttribute(position, i);
          if (point.y < lowest + 0.006) widest = Math.max(widest, Math.abs(point.x));
        }
      });
      chinWidth[head] = widest;
      person.dispose();
    }
    expect(chinWidth.square).toBeGreaterThan(chinWidth.standard);
    expect(chinWidth.standard).toBeGreaterThan(chinWidth.soft);
    // and the jaw values themselves are ordered the other way round
    expect(HEAD_JAW.square).toBeLessThan(HEAD_JAW.standard);
    expect(HEAD_JAW.standard).toBeLessThan(HEAD_JAW.soft);
  });
});

describe('every face style paints (task T5)', () => {
  it('paints each combination of eyes, brows, mouth and nose into a full face cell without throwing', () => {
    const base = demoLook();
    for (const eyes of EYE_STYLES) {
      for (const brows of BROW_STYLES) {
        for (const mouth of MOUTH_STYLES) {
          for (const nose of NOSE_STYLES) {
            const look: Look = {
              ...base,
              face: {
                eyes: { style: eyes, color: '#335577' },
                brows: { style: brows, color: '#443322' },
                mouth: { style: mouth, color: '#aa3344' },
                nose,
                extras: ['blush', 'freckles', 'lashes-long', 'beauty-mark']
              }
            };
            const image = paintAtlas(look, SLIM);
            expect(image.data.length).toBe(image.width * image.height * 4);
          }
        }
      }
    }
  });
});
