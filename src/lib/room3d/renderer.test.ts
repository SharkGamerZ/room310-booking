import { Group, Mesh, Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { easeInOutCubic, findInteractiveName } from './renderer';

function meshNamed(name: string): Mesh {
  const mesh = new Mesh();
  mesh.name = name;
  return mesh;
}

describe('renderer picking names', () => {
  it('returns the seat group for a child mesh', () => {
    const seat = new Group();
    seat.name = 'seat-3';
    const chair = meshNamed('chair-3');
    seat.add(chair);
    expect(findInteractiveName(chair)).toBe('seat-3');
  });

  it('returns avatar groups too', () => {
    const avatar = new Group();
    avatar.name = 'avatar-francesco';
    const head = meshNamed('head');
    avatar.add(head);
    expect(findInteractiveName(head)).toBe('avatar-francesco');
  });

  it('returns the nearest matching ancestor', () => {
    const seat = new Group();
    seat.name = 'seat-1';
    const avatar = new Group();
    avatar.name = 'avatar-matteo';
    const arm = meshNamed('arm');
    seat.add(avatar);
    avatar.add(arm);
    expect(findInteractiveName(arm)).toBe('avatar-matteo');
  });

  it('ignores everything else', () => {
    expect(findInteractiveName(null)).toBeNull();
    expect(findInteractiveName(meshNamed('floor'))).toBeNull();
    expect(findInteractiveName(new Object3D())).toBeNull();
  });
});

describe('turn easing', () => {
  it('starts slow, ends soft and is monotonic', () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(1)).toBe(1);
    expect(easeInOutCubic(0.5)).toBeCloseTo(0.5, 6);
    expect(easeInOutCubic(0.1)).toBeLessThan(0.05);
    expect(easeInOutCubic(0.9)).toBeGreaterThan(0.95);
    let previous = 0;
    for (let t = 0; t <= 1; t += 0.05) {
      const value = easeInOutCubic(t);
      expect(value).toBeGreaterThanOrEqual(previous);
      previous = value;
    }
  });

  it('clamps outside 0..1', () => {
    expect(easeInOutCubic(-1)).toBe(0);
    expect(easeInOutCubic(2)).toBe(1);
  });
});
