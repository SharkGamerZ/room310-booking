import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { ROOM_THEMES } from '../src/lib/room3d/theme';

/**
 * index.html starts the room.glb download from a small inline script. These tests run that script against a
 * fake browser, so the conditions that decide whether the 450 KB is fetched stay in line with the app.
 */
const html = readFileSync(join(__dirname, '..', 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
const preloadScript = scripts.find((code) => code.includes("rel = 'preload'"));

interface Browser {
  stored?: Record<string, string>;
  search?: string;
  phone?: boolean;
  connection?: { saveData?: boolean };
  deviceMemory?: number;
}

function run(browser: Browser): Array<Record<string, unknown>> {
  if (!preloadScript) throw new Error('no preload script in index.html');
  const links: Array<Record<string, unknown>> = [];
  runInNewContext(preloadScript, {
    localStorage: { getItem: (key: string) => browser.stored?.[key] ?? null },
    location: { search: browser.search ?? '' },
    matchMedia: (query: string) => ({ matches: query === '(max-width: 599px)' && browser.phone === true }),
    navigator: { connection: browser.connection, deviceMemory: browser.deviceMemory },
    document: {
      createElement: () => ({} as Record<string, unknown>),
      head: { appendChild: (link: Record<string, unknown>) => links.push(link) }
    }
  });
  return links;
}

describe('index.html room.glb preload', () => {
  it('points at the file the room loads', () => {
    expect(preloadScript).toBeTruthy();
    const [link] = run({});
    expect(link.href).toBe(`${ROOM_THEMES.habbo.base}room.glb`);
    expect(link).toMatchObject({ rel: 'preload', as: 'fetch', crossOrigin: 'anonymous' });
  });

  it('preloads on desktop and on a phone that shows the room', () => {
    expect(run({})).toHaveLength(1);
    expect(run({ phone: true })).toHaveLength(1);
    expect(run({ phone: true, stored: { 'room310.phoneView': 'room' }, deviceMemory: 2 })).toHaveLength(1);
  });

  it('does not preload when the room is off or the phone opens on the plan', () => {
    expect(run({ stored: { 'room310.room3d': '0' } })).toHaveLength(0);
    expect(run({ search: '?room3d=0' })).toHaveLength(0);
    expect(run({ search: '?x=1&room3d=0&y=2' })).toHaveLength(0);
    expect(run({ phone: true, stored: { 'room310.phoneView': 'plan' } })).toHaveLength(0);
    expect(run({ phone: true, deviceMemory: 2 })).toHaveLength(0);
    expect(run({ phone: true, connection: { saveData: true } })).toHaveLength(0);
  });

  it('?room3d=1 beats a stored opt-out, and a desktop ignores the phone-only rules', () => {
    expect(run({ search: '?room3d=1', stored: { 'room310.room3d': '0' } })).toHaveLength(1);
    expect(run({ phone: false, deviceMemory: 2, stored: { 'room310.phoneView': 'plan' } })).toHaveLength(1);
  });

  it('never throws when storage is blocked', () => {
    expect(() =>
      runInNewContext(preloadScript ?? '', {
        localStorage: { getItem: () => { throw new Error('blocked'); } },
        location: { search: '' },
        matchMedia: () => ({ matches: false }),
        navigator: {},
        document: { createElement: () => ({}), head: { appendChild: () => undefined } }
      })
    ).not.toThrow();
  });
});
