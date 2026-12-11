import { flakePosition, LIGHTS, lightIsOn, treeLightPosition } from '../../src/lib/room3d/life';

/** An arbitrary tree spot: the formulas must agree wherever the tree stands. */
export const GOLDEN_TREE: [number, number, number] = [3.1, 0.02, 0.9];
const SECONDS = [0, 0.5, 3.17, 12.9, 60, 301.3, 3600.25];
const FLAKES = 24;

const round = (value: number): number => Math.round(value * 1e7) / 1e7;

/** What the web room's snow and tree lights give: tv-pi/tests/golden-life.json, compared by test_anim.py. */
export function goldenLife() {
  const flakes: { index: number; seconds: number; x: number; y: number }[] = [];
  for (let index = 0; index < FLAKES; index += 1) {
    for (const seconds of SECONDS) {
      const { x, y } = flakePosition(index, seconds);
      flakes.push({ index, seconds, x: round(x), y: round(y) });
    }
  }
  const lights: { index: number; seconds: number; on: boolean; position: number[] }[] = [];
  for (let index = 0; index < LIGHTS; index += 1) {
    const p = treeLightPosition(index, ...GOLDEN_TREE);
    for (const seconds of SECONDS) {
      lights.push({ index, seconds, on: lightIsOn(index, seconds), position: [round(p.x), round(p.y), round(p.z)] });
    }
  }
  return { tree: GOLDEN_TREE, flakes, lights };
}
