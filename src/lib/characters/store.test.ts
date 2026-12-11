import { describe, expect, it } from 'vitest';
import { createLooksApi, LooksApiError, type FetchLike } from './api';
import { BASE_LOOK } from './fixtures/looks';
import { changedSlugs, createLooksStore, toStoredLook } from './store';
import type { Look } from './types';

const base = BASE_LOOK as unknown as Look;

function look(id: string, overrides: Record<string, unknown> = {}): Look {
  return { ...structuredClone(base), id, name: id, ...overrides } as Look;
}

/** A tweak that changes the 3D person (renderHash). */
function tall(id: string, height: number): Look {
  const copy = look(id);
  return { ...copy, body: { ...copy.body, height } };
}

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
}

type Responder = (call: Call) => { status?: number; body?: unknown; headers?: Record<string, string> } | Error;

function fakeFetch(responder: Responder): { fetch: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    const call: Call = {
      url,
      method: (init?.method ?? 'GET').toUpperCase(),
      headers,
      body: typeof init?.body === 'string' ? init.body : null
    };
    calls.push(call);
    const answer = responder(call);
    if (answer instanceof Error) throw answer;
    const status = answer.status ?? 200;
    const text = answer.body === undefined ? '' : JSON.stringify(answer.body);
    return new Response(status === 304 ? null : text, { status, headers: answer.headers });
  };
  return { fetch, calls };
}

const ME = { slug: 'matteo', override: null, default: look('matteo'), stale: false, rev: 0 };

describe('toStoredLook', () => {
  it('drops the repo-only fields the API rejects', () => {
    const stored = toStoredLook({ ...look('a'), $schema: '../schema/x.json', github: 'someone' });
    expect('$schema' in stored).toBe(false);
    expect('github' in stored).toBe(false);
    expect(stored.id).toBe('a');
  });
});

describe('changedSlugs', () => {
  it('lists added, removed and changed looks, not identical ones', () => {
    const before = { a: look('a'), b: look('b'), c: look('c') };
    const after = { a: look('a'), b: tall('b', 1.9), d: look('d') };
    expect(changedSlugs(before, after)).toEqual(['b', 'c', 'd']);
  });

  it('ignores changes that do not rebuild the avatar (name)', () => {
    expect(changedSlugs({ a: look('a') }, { a: look('a', { name: 'Other' }) })).toEqual([]);
  });
});

describe('looks api client', () => {
  it('GET /api/looks sends If-None-Match and understands 304', async () => {
    const { fetch, calls } = fakeFetch((call) =>
      call.headers['if-none-match'] === '"looks-3"'
        ? { status: 304 }
        : { body: { rev: 3, looks: { a: look('a') } }, headers: { ETag: '"looks-3"' } }
    );
    const api = createLooksApi(fetch);
    const first = await api.getLooks();
    expect(first.notModified).toBe(false);
    if (first.notModified) throw new Error('unreachable');
    expect(first.etag).toBe('"looks-3"');
    expect(first.listing.rev).toBe(3);
    const second = await api.getLooks(first.etag);
    expect(second).toEqual({ notModified: true, etag: '"looks-3"' });
    expect(calls[1]?.headers['if-none-match']).toBe('"looks-3"');
  });

  it('PUT sends the revision as If-Match and a JSON body', async () => {
    const saved = look('matteo');
    const { fetch, calls } = fakeFetch(() => ({ body: { slug: 'matteo', look: saved, rev: 4, looksRev: 9 } }));
    const result = await createLooksApi(fetch).saveMyLook(saved, 3);
    expect(result).toEqual({ slug: 'matteo', look: saved, rev: 4, looksRev: 9 });
    expect(calls[0]?.method).toBe('PUT');
    expect(calls[0]?.headers['if-match']).toBe('3');
    expect(calls[0]?.headers['content-type']).toBe('application/json');
    expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual(saved);
  });

  it('maps error answers to LooksApiError with their details', async () => {
    const issues = [{ path: 'wear.hair', code: 'unknown-part', message: 'No such hair.' }];
    const { fetch } = fakeFetch((call) => {
      if (call.url === '/api/me/look' && call.method === 'PUT' && call.headers['if-match'] === '1')
        return { status: 409, body: { error: 'conflict', message: 'Changed.', rev: 5, look: look('x') } };
      if (call.headers['if-match'] === '2') return { status: 428, body: { error: 'precondition_required', message: 'Need it.' } };
      if (call.headers['if-match'] === '3') return { status: 429, body: { error: 'rate_limited', message: 'Slow down.' } };
      return { status: 400, body: { error: 'invalid_look', message: 'Bad.', errors: issues } };
    });
    const api = createLooksApi(fetch);
    const conflict = await api.saveMyLook(look('x'), 1).catch((e: unknown) => e);
    expect(conflict).toBeInstanceOf(LooksApiError);
    expect((conflict as LooksApiError).isConflict).toBe(true);
    expect((conflict as LooksApiError).rev).toBe(5);
    expect((conflict as LooksApiError).look?.id).toBe('x');
    const required = (await api.saveMyLook(look('x'), 2).catch((e: unknown) => e)) as LooksApiError;
    expect(required.status).toBe(428);
    const limited = (await api.saveMyLook(look('x'), 3).catch((e: unknown) => e)) as LooksApiError;
    expect(limited.isRateLimited).toBe(true);
    const invalid = (await api.saveMyLook(look('x'), 4).catch((e: unknown) => e)) as LooksApiError;
    expect(invalid.isInvalidLook).toBe(true);
    expect(invalid.errors).toEqual(issues);
  });

  it('turns a network failure into an offline error', async () => {
    const { fetch } = fakeFetch(() => new TypeError('Failed to fetch'));
    const error = (await createLooksApi(fetch).getMyLook().catch((e: unknown) => e)) as LooksApiError;
    expect(error.isOffline).toBe(true);
  });

  it('rejects answers of the wrong shape', async () => {
    const { fetch } = fakeFetch(() => ({ body: { nope: true } }));
    const error = (await createLooksApi(fetch).getMyLook().catch((e: unknown) => e)) as LooksApiError;
    expect(error.code).toBe('bad_response');
  });

  it('admin calls use the admin routes', async () => {
    const { fetch, calls } = fakeFetch((call) => {
      if (call.method === 'DELETE') return { body: { slug: 'a', default: null, rev: 0, looksRev: 2 } };
      return { body: { slug: 'a', look: look('a'), rev: 1, looksRev: 2 } };
    });
    const api = createLooksApi(fetch);
    await api.adminSave('a', look('a'));
    await api.adminSave('a', look('a'), 7);
    await api.adminReset('a');
    await api.adminRestore('a', 12);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'PUT /api/admin/looks/a',
      'PUT /api/admin/looks/a',
      'DELETE /api/admin/looks/a',
      'POST /api/admin/looks/a/restore/12'
    ]);
    expect(calls[0]?.headers['if-match']).toBeUndefined();
    expect(calls[1]?.headers['if-match']).toBe('7');
  });
});

describe('looks store', () => {
  it('effectiveLook prefers the override, then the default, then guest', () => {
    const store = createLooksStore({
      fetchImpl: fakeFetch(() => ({ body: {} })).fetch,
      defaults: { a: look('a'), guest: look('guest') }
    });
    expect(store.effectiveLook('a')?.id).toBe('a');
    expect(store.effectiveLook('stranger')?.id).toBe('guest');
    expect(store.effectiveLook('__proto__')?.id).toBe('guest');
    expect(createLooksStore({ fetchImpl: fakeFetch(() => ({ body: {} })).fetch }).effectiveLook('a')).toBeNull();
  });

  it('refresh keeps the ETag and a 304 changes nothing; concurrent calls share one request', async () => {
    const mine = look('a', { name: 'Override' });
    const { fetch, calls } = fakeFetch((call) =>
      call.headers['if-none-match'] === '"looks-2"'
        ? { status: 304 }
        : { body: { rev: 2, looks: { a: mine } }, headers: { ETag: '"looks-2"' } }
    );
    const store = createLooksStore({ fetchImpl: fetch, defaults: { a: look('a') } });
    await Promise.all([store.refresh(), store.refresh()]);
    expect(calls).toHaveLength(1);
    expect(store.effectiveLook('a')?.name).toBe('Override');
    await store.refresh();
    expect(calls).toHaveLength(2);
    expect(calls[1]?.headers['if-none-match']).toBe('"looks-2"');
    expect(store.effectiveLook('a')?.name).toBe('Override');
  });

  it('noteLooksRev refetches only when the revision moved', async () => {
    let rev = 1;
    const { fetch, calls } = fakeFetch(() => ({ body: { rev, looks: {} }, headers: { ETag: `"looks-${rev}"` } }));
    const store = createLooksStore({ fetchImpl: fetch });
    expect(await store.noteLooksRev(1)).toBe(true); // first sight lists
    expect(await store.noteLooksRev(1)).toBe(false);
    expect(await store.noteLooksRev(undefined)).toBe(false);
    rev = 2;
    expect(await store.noteLooksRev(2)).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it('keeps the old overrides and records an error when a refresh fails', async () => {
    let fail = false;
    const { fetch } = fakeFetch(() =>
      fail ? new TypeError('down') : { body: { rev: 1, looks: { a: look('a', { name: 'Kept' }) } }, headers: { ETag: '"looks-1"' } }
    );
    const store = createLooksStore({ fetchImpl: fetch });
    await store.refresh();
    fail = true;
    await store.refresh();
    expect(store.effectiveLook('a')?.name).toBe('Kept');
    let error: string | null = null;
    store.subscribe((state) => (error = state.error))();
    expect(error).not.toBeNull();
  });

  it('loadDefaults reads the repo file and tolerates a 404', async () => {
    const good = createLooksStore({
      fetchImpl: fakeFetch(() => ({ body: { version: 1, set: 'room310', characters: { a: look('a') } } })).fetch
    });
    await good.loadDefaults();
    expect(good.effectiveLook('a')?.id).toBe('a');
    const missing = createLooksStore({ fetchImpl: fakeFetch(() => ({ status: 404, body: {} })).fetch });
    await missing.loadDefaults();
    expect(missing.effectiveLook('a')).toBeNull();
  });

  it('saveMine sends my slug revision, strips repo fields and updates overrides and rev', async () => {
    const saved = look('matteo', { name: 'Saved' });
    const { fetch, calls } = fakeFetch((call) => {
      if (call.method === 'GET') return { body: ME };
      return { body: { slug: 'matteo', look: saved, rev: 1, looksRev: 6 } };
    });
    const store = createLooksStore({ fetchImpl: fetch });
    await store.loadMe();
    const result = await store.saveMine({ ...saved, $schema: 'x', github: 'y' });
    expect(result).toMatchObject({ ok: true, slug: 'matteo', rev: 1 });
    const put = calls.find((c) => c.method === 'PUT');
    expect(put?.headers['if-match']).toBe('0');
    expect(JSON.parse(put?.body ?? '{}')).not.toHaveProperty('$schema');
    expect(store.effectiveLook('matteo')?.name).toBe('Saved');
    // The next save replaces revision 1.
    await store.saveMine(saved);
    expect(calls.filter((c) => c.method === 'PUT')[1]?.headers['if-match']).toBe('1');
  });

  it('saveMine before loadMe answers no_me without calling the server', async () => {
    const { fetch, calls } = fakeFetch(() => ({ body: {} }));
    const result = await createLooksStore({ fetchImpl: fetch }).saveMine(look('x'));
    expect(result).toMatchObject({ ok: false, kind: 'no_me' });
    expect(calls).toHaveLength(0);
  });

  it('a conflict is held, then Keep mine overwrites with the server revision', async () => {
    const theirs = look('matteo', { name: 'Theirs' });
    const mine = look('matteo', { name: 'Mine' });
    const { fetch, calls } = fakeFetch((call) => {
      if (call.method === 'GET') return { body: ME };
      if (call.headers['if-match'] === '0')
        return { status: 409, body: { error: 'conflict', message: 'Changed.', rev: 4, look: theirs } };
      return { body: { slug: 'matteo', look: mine, rev: 5, looksRev: 12 } };
    });
    const store = createLooksStore({ fetchImpl: fetch });
    await store.loadMe();
    const first = await store.saveMine(mine);
    expect(first).toMatchObject({ ok: false, kind: 'conflict', conflict: { rev: 4 } });
    let conflictRev: number | null = null;
    store.subscribe((state) => (conflictRev = state.conflict?.rev ?? null))();
    expect(conflictRev).toBe(4);
    const second = await store.saveMine(mine, { overwrite: true });
    expect(second).toMatchObject({ ok: true, rev: 5 });
    expect(calls.filter((c) => c.method === 'PUT')[1]?.headers['if-match']).toBe('4');
    let after: unknown = 'unset';
    store.subscribe((state) => (after = state.conflict))();
    expect(after).toBeNull();
  });

  it('adoptConflict takes the server copy as mine', async () => {
    const theirs = look('matteo', { name: 'Theirs' });
    const { fetch } = fakeFetch((call) =>
      call.method === 'GET'
        ? { body: ME }
        : { status: 409, body: { error: 'conflict', message: 'Changed.', rev: 4, look: theirs } }
    );
    const store = createLooksStore({ fetchImpl: fetch });
    await store.loadMe();
    await store.saveMine(look('matteo'));
    store.adoptConflict();
    expect(store.effectiveLook('matteo')?.name).toBe('Theirs');
    let me: { rev: number } | null = null;
    store.subscribe((state) => (me = state.me))();
    expect(me).toMatchObject({ rev: 4 });
  });

  it('returns validation errors, rate limits and sign-out as results, never throws', async () => {
    const issues = [{ path: 'wear.top', code: 'required', message: 'A top is needed.' }];
    const answers = [
      { status: 400, body: { error: 'invalid_look', message: 'Bad.', errors: issues } },
      { status: 429, body: { error: 'rate_limited', message: 'Slow down.' } },
      { status: 401, body: { error: 'sign_in', message: 'Sign in.' } }
    ];
    let index = 0;
    const { fetch } = fakeFetch((call) => (call.method === 'GET' ? { body: ME } : answers[index++]!));
    const store = createLooksStore({ fetchImpl: fetch });
    await store.loadMe();
    expect(await store.saveMine(look('matteo'))).toMatchObject({ ok: false, kind: 'invalid', errors: issues });
    expect(await store.saveMine(look('matteo'))).toMatchObject({ ok: false, kind: 'rate_limited' });
    expect(await store.saveMine(look('matteo'))).toMatchObject({ ok: false, kind: 'signed_out' });
  });

  it('resetMine drops my override and answers with the repo default', async () => {
    const override = look('matteo', { name: 'Override' });
    const { fetch } = fakeFetch((call) => {
      if (call.url === '/api/me/look' && call.method === 'GET') return { body: { ...ME, override, rev: 2 } };
      if (call.url === '/api/looks') return { body: { rev: 3, looks: { matteo: override } }, headers: { ETag: '"looks-3"' } };
      return { body: { slug: 'matteo', default: ME.default, rev: 0, looksRev: 4 } };
    });
    const store = createLooksStore({ fetchImpl: fetch, defaults: { matteo: ME.default } });
    await store.loadMe();
    await store.refresh();
    expect(store.effectiveLook('matteo')?.name).toBe('Override');
    const result = await store.resetMine();
    expect(result).toMatchObject({ ok: true, slug: 'matteo' });
    expect(store.effectiveLook('matteo')?.name).toBe('matteo');
    let me: { rev: number; override: unknown } | null = null;
    store.subscribe((state) => (me = state.me))();
    expect(me).toMatchObject({ rev: 0, override: null });
  });

  it('resetMine treats 404 no_override as already reset', async () => {
    const { fetch } = fakeFetch((call) =>
      call.method === 'GET' ? { body: ME } : { status: 404, body: { error: 'no_override', message: 'None.' } }
    );
    const store = createLooksStore({ fetchImpl: fetch });
    await store.loadMe();
    expect(await store.resetMine()).toMatchObject({ ok: true, slug: 'matteo' });
  });

  it('stale detection follows the server flag; keepMine saves the override again', async () => {
    const override = look('matteo', { name: 'Override' });
    const { fetch, calls } = fakeFetch((call) => {
      if (call.method === 'GET') return { body: { ...ME, override, stale: true, rev: 3 } };
      return { body: { slug: 'matteo', look: override, rev: 4, looksRev: 20 } };
    });
    const store = createLooksStore({ fetchImpl: fetch });
    expect(store.isStale()).toBe(false);
    await store.loadMe();
    expect(store.isStale()).toBe(true);
    expect(await store.keepMine()).toMatchObject({ ok: true, rev: 4 });
    expect(calls.find((c) => c.method === 'PUT')?.headers['if-match']).toBe('3');
    expect(store.isStale()).toBe(false);
  });

  it('uses the slug of GET /api/me/look, also for people outside the roster', async () => {
    const { fetch } = fakeFetch((call) =>
      call.method === 'GET'
        ? { body: { slug: 'newperson', override: null, default: null, stale: false, rev: 0 } }
        : { body: { slug: 'newperson', look: look('newperson'), rev: 1, looksRev: 1 } }
    );
    const store = createLooksStore({ fetchImpl: fetch, defaults: { guest: look('guest') } });
    await store.loadMe();
    expect(store.effectiveLook('newperson')?.id).toBe('guest');
    await store.saveMine(look('newperson'));
    expect(store.effectiveLook('newperson')?.id).toBe('newperson');
  });
});
