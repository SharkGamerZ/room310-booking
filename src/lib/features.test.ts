import { describe, expect, it } from 'vitest';
import { resolveEditorFlag, resolveRoom3dFlag } from './features';

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key)
  };
}

describe('SHOW_CHARACTER_EDITOR (T20: on for everybody)', () => {
  it('is on with no query and nothing stored', () => {
    expect(resolveEditorFlag('', memory())).toBe(true);
    expect(resolveEditorFlag('?hour=12', memory())).toBe(true);
  });

  it('?editor=0 turns it off and remembers it in this browser', () => {
    const storage = memory();
    expect(resolveEditorFlag('?editor=0', storage)).toBe(false);
    expect(storage.data.get('room310.characterEditor')).toBe('0');
    expect(resolveEditorFlag('', storage)).toBe(false);
  });

  it('?editor=1 turns it back on and forgets the opt-out', () => {
    const storage = memory({ 'room310.characterEditor': '0' });
    expect(resolveEditorFlag('?editor=1', storage)).toBe(true);
    expect(storage.data.has('room310.characterEditor')).toBe(false);
    expect(resolveEditorFlag('', storage)).toBe(true);
  });

  it('an old opt-in (stored 1) stays on', () => {
    expect(resolveEditorFlag('', memory({ 'room310.characterEditor': '1' }))).toBe(true);
  });

  it('works without storage, and ?editor=0 still holds for that page load', () => {
    expect(resolveEditorFlag('', null)).toBe(true);
    expect(resolveEditorFlag('?editor=0', null)).toBe(false);
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      }
    };
    expect(resolveEditorFlag('', broken)).toBe(true);
    expect(resolveEditorFlag('?editor=0', broken)).toBe(false);
  });
});

describe('SHOW_ROOM_3D (on for everybody, ?room3d=0 opts out per browser)', () => {
  it('is on with no query and nothing stored', () => {
    expect(resolveRoom3dFlag('', memory())).toBe(true);
    expect(resolveRoom3dFlag('?hour=12', memory())).toBe(true);
  });

  it('?room3d=0 turns it off and remembers it in this browser', () => {
    const storage = memory();
    expect(resolveRoom3dFlag('?room3d=0', storage)).toBe(false);
    expect(storage.data.get('room310.room3d')).toBe('0');
    expect(resolveRoom3dFlag('', storage)).toBe(false);
  });

  it('?room3d=1 turns it back on and forgets the opt-out', () => {
    const storage = memory({ 'room310.room3d': '0' });
    expect(resolveRoom3dFlag('?room3d=1', storage)).toBe(true);
    expect(storage.data.has('room310.room3d')).toBe(false);
    expect(resolveRoom3dFlag('', storage)).toBe(true);
  });

  it('an old preview opt-in (stored 1) stays on', () => {
    expect(resolveRoom3dFlag('', memory({ 'room310.room3d': '1' }))).toBe(true);
  });

  it('works without storage, and ?room3d=0 still holds for that page load', () => {
    expect(resolveRoom3dFlag('', null)).toBe(true);
    expect(resolveRoom3dFlag('?room3d=0', null)).toBe(false);
  });
});
