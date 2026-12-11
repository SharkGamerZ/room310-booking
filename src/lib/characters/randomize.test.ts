import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { randomizeLook } from './randomize';
import { validateLook } from './validate';
import type { Look, SlimIndex } from './types';

const INDEX = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../public/room3d/habbo/parts/index.slim.json', import.meta.url)), 'utf8')
) as SlimIndex;

function baseLook(): Look {
  return {
    version: 1,
    id: 'matteo',
    name: 'Matteo',
    body: { height: 1.75, build: 'average', legs: 'average', head: 'standard', skin: '#e8b592' },
    face: {
      eyes: { style: 'round', color: '#3b2a20' },
      brows: { style: 'straight', color: '#2a201a' },
      mouth: { style: 'smile', color: '#9a4b3c' },
      nose: 'small'
    },
    wear: {
      hair: { id: 'short-crop', colors: { main: '#4d3427', fade: '#8e684e' } },
      eyewear: { id: 'glasses-round', colors: { frame: '#c9a24a' } },
      top: { id: 'tee-crew', colors: { main: '#8e8f91' } },
      bottom: { id: 'jeans-straight', colors: { main: '#3a5578', accent: '#6f8fb5' } },
      shoes: { id: 'sneakers-low', colors: { main: '#e3e3db', sole: '#b0b1a9' } }
    }
  };
}

describe('randomizeLook', () => {
  it('passes the real validator for 500 seeds', () => {
    for (let seed = 0; seed < 500; seed += 1) {
      const look = randomizeLook(baseLook(), INDEX, { seed });
      const result = validateLook(look, INDEX, { source: 'repo' });
      expect(result.ok, `seed ${seed}`).toBe(true);
      expect(look.wear.top ?? look.wear.bottom).toBeDefined();
      const ids = Object.values(look.wear).map((item) => item!.id);
      expect(new Set(ids).size, `seed ${seed} unique ids`).toBe(ids.length);
    }
  });

  it('gives the same look for the same seed and different looks for different seeds', () => {
    const first = randomizeLook(baseLook(), INDEX, { seed: 'again' });
    const second = randomizeLook(baseLook(), INDEX, { seed: 'again' });
    expect(second).toEqual(first);

    const looks = new Set(
      Array.from({ length: 20 }, (_, seed) => JSON.stringify(randomizeLook(baseLook(), INDEX, { seed })))
    );
    expect(looks.size).toBeGreaterThan(10);
  });

  it('keeps locked slots exactly as they were', () => {
    const base = baseLook();
    const holds = randomizeLook(base, INDEX, {
      seed: 41,
      locks: { slots: ['hair', 'top', 'bottom', 'shoes'] }
    });
    expect(holds.wear.hair).toEqual(base.wear.hair);
    expect(holds.wear.top).toEqual(base.wear.top);
    expect(holds.wear.bottom).toEqual(base.wear.bottom);
    expect(holds.wear.shoes).toEqual(base.wear.shoes);
  });

  it('keeps locked colours while styles and other colours may change', () => {
    const base = baseLook();
    let changedStyles = 0;
    let eyewearSeen = 0;
    for (let seed = 0; seed < 80; seed += 1) {
      const look = randomizeLook(base, INDEX, {
        seed,
        locks: { colours: ['skin', 'eyes', 'brows', 'mouth', 'hair', 'clothing', 'frames'] }
      });
      expect(validateLook(look, INDEX, { source: 'repo' }).ok, `seed ${seed}`).toBe(true);
      expect(look.body.skin).toBe(base.body.skin);
      expect(look.face.eyes.color).toBe(base.face.eyes.color);
      expect(look.face.brows.color).toBe(base.face.brows.color);
      expect(look.face.mouth.color).toBe(base.face.mouth.color);
      if (look.wear.hair?.id !== 'bald') {
        // bald has no hair colour to carry over
        expect(look.wear.hair?.colors?.main).toBe(base.wear.hair?.colors?.main);
      }
      expect(look.wear.bottom?.colors?.main).toBe(base.wear.bottom?.colors?.main);
      if (look.wear.hair?.id !== base.wear.hair?.id) {
        changedStyles += 1;
      }
      if (look.wear.eyewear) {
        eyewearSeen += 1;
        expect(look.wear.eyewear.colors?.frame).toBe(base.wear.eyewear?.colors?.frame);
      }
    }
    expect(changedStyles).toBeGreaterThan(0);
    expect(eyewearSeen).toBeGreaterThan(0);
  });

  it('keeps the whole body when the body lock is on', () => {
    const base = baseLook();
    for (let seed = 0; seed < 20; seed += 1) {
      const look = randomizeLook(base, INDEX, { seed, locks: { body: true } });
      expect(look.body).toEqual(base.body);
    }
  });

  it('still returns a valid look when the starting look is broken', () => {
    const broken = baseLook();
    broken.body.skin = 'not-a-colour';
    broken.wear = { hair: { id: 'missing-part' }, top: { id: 'also-missing' } };
    const look = randomizeLook(broken, INDEX, { seed: 3 });
    expect(validateLook(look, INDEX, { source: 'repo' }).ok).toBe(true);
    expect(look.wear.top).toBeDefined();
    expect(look.wear.bottom).toBeDefined();
  });
});
