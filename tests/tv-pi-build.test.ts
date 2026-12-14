import { beforeEach, describe, expect, it } from 'vitest';
import app from '../worker/index';
import type { Bindings } from '../worker/env';
import { createDb } from './helpers/d1';

// /api/tv/pi carries the deployed build (GIT_SHA), so /tv2d can reload itself after a deploy.

let env: Bindings & { GIT_SHA?: string };

beforeEach(() => {
  env = {
    DB: createDb(),
    ASSETS: { fetch: async () => new Response('asset') },
    OFFICE_CODE: 'office-test',
    ADMIN_CODE: 'admin-test'
  };
});

function cookieFrom(response: Response, name: string): string {
  const header = response.headers.getSetCookie().find((line) => line.startsWith(`${name}=`));
  if (!header) throw new Error(`no ${name} cookie`);
  return header.split(';')[0];
}

async function post(path: string, body: unknown, cookie?: string): Promise<Response> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (cookie) headers.cookie = cookie;
  return app.request(path, { method: 'POST', headers, body: JSON.stringify(body) }, env);
}

async function pairedDisplay(): Promise<string> {
  const admin = cookieFrom(await post('/api/admin/login', { code: 'admin-test' }), 'room310_admin');
  await post('/api/admin/display', { code: 'pidisplay1' }, admin);
  const paired = await post('/api/tv/login', { code: 'pidisplay1' });
  expect(paired.status).toBe(200);
  return cookieFrom(paired, 'room310_display');
}

async function pi(cookie: string): Promise<Record<string, unknown>> {
  const response = await app.request('/api/tv/pi', { headers: { cookie } }, env);
  expect(response.status).toBe(200);
  return (await response.json()) as Record<string, unknown>;
}

describe('GET /api/tv/pi build', () => {
  it('reports the deployed build and the same sha as /api/version', async () => {
    env.GIT_SHA = 'c'.repeat(40);
    const body = await pi(await pairedDisplay());
    expect(body.build).toBe('c'.repeat(40));
    const version = (await (await app.request('/api/version', {}, env)).json()) as { sha: string };
    expect(body.build).toBe(version.sha);
  });

  it('reports an empty build when the worker has no stamp, and keeps the rest of the payload', async () => {
    const body = await pi(await pairedDisplay());
    expect(body.build).toBe('');
    for (const key of ['v', 'version', 'serverTime', 'date', 'seconds', 'phase', 'open', 'roster', 'nextRoster', 'board']) {
      expect(body).toHaveProperty(key);
    }
    expect(body.v).toBe(1);
  });
});
