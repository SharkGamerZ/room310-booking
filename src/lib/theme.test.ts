import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The light / auto / dark switch: a fixed choice is stored, auto forgets it and follows the device. */
function setup(stored: string | null, systemDark: boolean) {
  const store = new Map<string, string>();
  if (stored) store.set('room310.colors', stored);
  const dataset: Record<string, string> = {};
  const meta = { content: '' };
  vi.stubGlobal('window', {});
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key)
  });
  vi.stubGlobal('matchMedia', () => ({ matches: systemDark, addEventListener: () => {} }));
  vi.stubGlobal('document', { documentElement: { dataset }, querySelector: () => meta });
  return { store, dataset, meta };
}

// The first dynamic import compiles the rune module: give it room when the whole suite runs in parallel.
vi.setConfig({ testTimeout: 20_000 });

describe('theme switch', () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllGlobals());

  it('starts on auto and follows the device', async () => {
    const env = setup(null, true);
    const { theme } = await import('./theme.svelte');
    expect(theme.mode).toBe('auto');
    expect(theme.scheme).toBe('dark');
    expect(env.dataset.theme).toBe('dark');
  });

  it('a fixed choice is stored and applied', async () => {
    const env = setup(null, true);
    const { theme } = await import('./theme.svelte');
    theme.set('light');
    expect(theme.mode).toBe('light');
    expect(theme.scheme).toBe('light');
    expect(env.store.get('room310.colors')).toBe('light');
    expect(env.dataset.theme).toBe('light');
    expect(env.meta.content).toBe('#EDE9E1');
    theme.set('dark');
    expect(env.store.get('room310.colors')).toBe('dark');
    expect(env.meta.content).toBe('#131715');
  });

  it('auto forgets the stored choice and follows the device again', async () => {
    const env = setup('dark', false);
    const { theme } = await import('./theme.svelte');
    expect(theme.mode).toBe('dark');
    theme.set('auto');
    expect(theme.mode).toBe('auto');
    expect(env.store.has('room310.colors')).toBe(false);
    expect(theme.scheme).toBe('light');
    expect(env.dataset.theme).toBe('light');
  });
});
