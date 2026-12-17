import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BASE_LOOK } from '../characters/fixtures/looks';
import type { Look } from '../characters/types';
import { bakeHash } from './geometry';

const draw = vi.fn(async (look: Look, ..._rest: unknown[]) => ({ hash: bakeHash(look), seat: new Blob(['seat']), walk: new Blob(['walk']) }));
vi.mock('./bake', () => ({ bakeLook: (look: Look, looks: unknown, options: unknown) => draw(look, looks, options) }));

const looks: Record<string, Look> = {};
vi.mock('../characters/store', () => ({
  looks: { loadDefaults: async () => {}, effectiveLooks: () => looks }
}));

const mk = (id: string, skin: string): Look => ({ ...structuredClone(BASE_LOOK), id, name: id, body: { ...BASE_LOOK.body, skin } }) as unknown as Look;

interface Call {
  url: string;
  method: string;
}
let calls: Call[];
let missing: Array<{ hash: string; slug: string }>;
let putStatus: number;

beforeEach(() => {
  vi.resetModules();
  draw.mockClear();
  for (const key of Object.keys(looks)) delete looks[key];
  calls = [];
  missing = [];
  putStatus = 201;
  vi.stubGlobal('document', { hidden: false });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: { method?: string }) => {
      calls.push({ url, method: init?.method ?? 'GET' });
      if (url === '/api/tv/sprites/missing') return new Response(JSON.stringify({ v: 1, missing }), { status: 200 });
      return new Response('{}', { status: putStatus });
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('bakeMissing', () => {
  it('does nothing when the Worker says nothing is missing (no render, no upload)', async () => {
    const { bakeMissing } = await import('./run');
    expect(await bakeMissing()).toBe(0);
    expect(draw).not.toHaveBeenCalled();
    expect(calls.map((c) => c.method)).toEqual(['GET']);
  });

  it('draws a missing look and uploads both atlases', async () => {
    const look = mk('francesco', '#111111');
    looks.francesco = look;
    missing = [{ hash: bakeHash(look), slug: 'francesco' }];
    const { bakeMissing } = await import('./run');
    expect(await bakeMissing()).toBe(1);
    expect(draw).toHaveBeenCalledTimes(1);
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.url)).toEqual([
      `/api/tv/sprite/${bakeHash(look)}/seat`,
      `/api/tv/sprite/${bakeHash(look)}/walk`
    ]);
  });

  it('skips a look this page sees differently from the Worker (a stale hash would be a wrong sprite)', async () => {
    looks.francesco = mk('francesco', '#111111');
    missing = [{ hash: bakeHash(mk('francesco', '#222222')), slug: 'francesco' }];
    const { bakeMissing } = await import('./run');
    expect(await bakeMissing()).toBe(0);
    expect(draw).not.toHaveBeenCalled();
  });

  it('draws at most MAX_PER_VISIT looks in one visit', async () => {
    const { bakeMissing, MAX_PER_VISIT } = await import('./run');
    for (let i = 0; i < MAX_PER_VISIT + 3; i += 1) {
      const look = mk(`p${i}`, `#10${i}000`);
      looks[look.id] = look;
      missing.push({ hash: bakeHash(look), slug: look.id });
    }
    expect(await bakeMissing()).toBe(MAX_PER_VISIT);
    expect(draw).toHaveBeenCalledTimes(MAX_PER_VISIT);
  });

  it('counts nothing as stored when the Worker refuses the upload', async () => {
    const look = mk('francesco', '#111111');
    looks.francesco = look;
    missing = [{ hash: bakeHash(look), slug: 'francesco' }];
    putStatus = 401;
    const { bakeMissing } = await import('./run');
    expect(await bakeMissing()).toBe(0);
  });

  it('survives a render that throws', async () => {
    const look = mk('francesco', '#111111');
    looks.francesco = look;
    missing = [{ hash: bakeHash(look), slug: 'francesco' }];
    draw.mockRejectedValueOnce(new Error('no webgl'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { bakeMissing } = await import('./run');
    expect(await bakeMissing()).toBe(0);
  });
});

describe('bakeSaved', () => {
  it('draws the saved look only when the Worker lists it as missing', async () => {
    const look = mk('francesco', '#111111');
    looks.francesco = look;
    const { bakeSaved } = await import('./run');
    expect(await bakeSaved(look)).toBe(false); // nothing missing: a pre-rendered look, or already baked
    expect(draw).not.toHaveBeenCalled();
    missing = [{ hash: bakeHash(look), slug: 'francesco' }];
    expect(await bakeSaved(look)).toBe(true);
    expect(draw).toHaveBeenCalledTimes(1);
  });
});
