/**
 * Client for the character looks API (worker/looks.ts, spec 8.2).
 *
 * Plain fetch, no Svelte and no three.js, so it runs in the main bundle and in node tests. It does
 * not use src/lib/api.ts (that file belongs to the UI thread); it has its own small error type.
 *
 *   GET    /api/looks                  -> { rev, looks }, ETag, 304
 *   GET    /api/me/look                -> { slug, override | null, default | null, stale, rev }
 *   PUT    /api/me/look  If-Match: rev -> { slug, look, rev, looksRev }
 *   DELETE /api/me/look                -> { slug, default | null, rev: 0, looksRev }
 *   /api/admin/looks...                admin cookie, see the `admin*` functions
 *
 * Errors worth telling apart (the store maps them to results the UI can show):
 *   400 invalid_look   { errors: [{ path, code, message }] }
 *   401 sign_in | admin_required
 *   409 conflict       { rev, look }  somebody saved in between
 *   428 precondition_required         (a client bug: If-Match missing)
 *   429 rate_limited                  30 saves per hour
 */

import type { Look, ValidationIssue } from './types';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Message shown when the network is gone. Same wording idea as the rest of the app. */
export const LOOKS_OFFLINE_MESSAGE = 'You are offline. Your look can be saved once you are back online.';

export class LooksApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** Validation issues of a 400 `invalid_look`, else empty. */
  readonly errors: ValidationIssue[];
  /** Server revision of a 409 `conflict`, else null. */
  readonly rev: number | null;
  /** Server look of a 409 `conflict` (null when the slug has no override), else undefined. */
  readonly look: Look | null | undefined;

  constructor(
    status: number,
    code: string,
    message: string,
    extra: { errors?: ValidationIssue[]; rev?: number | null; look?: Look | null } = {}
  ) {
    super(message);
    this.name = 'LooksApiError';
    this.status = status;
    this.code = code;
    this.errors = extra.errors ?? [];
    this.rev = extra.rev ?? null;
    this.look = extra.look;
  }

  get isConflict(): boolean {
    return this.status === 409 && this.code === 'conflict';
  }
  get isOffline(): boolean {
    return this.status === 0;
  }
  get isSignedOut(): boolean {
    return this.status === 401;
  }
  get isRateLimited(): boolean {
    return this.status === 429;
  }
  get isInvalidLook(): boolean {
    return this.status === 400 && this.code === 'invalid_look';
  }
}

// ---------------------------------------------------------------- response shapes

export interface LooksListing {
  /** Global revision (highest history id). Changes on every save and reset. */
  rev: number;
  looks: Record<string, Look>;
}

/** Result of `getLooks`: the new listing, or `notModified` when the ETag still matches. */
export type LooksFetch =
  | { notModified: true; etag: string | null }
  | { notModified: false; etag: string | null; listing: LooksListing };

export interface MyLook {
  slug: string;
  override: Look | null;
  default: Look | null;
  /** The repo default changed since the override was saved. */
  stale: boolean;
  /** Revision to send as If-Match (0 when there is no override). */
  rev: number;
}

export interface SavedLook {
  slug: string;
  look: Look;
  rev: number;
  looksRev: number;
}

export interface ResetLook {
  slug: string;
  default: Look | null;
  rev: 0;
  looksRev: number;
}

export interface AdminLookView {
  slug: string;
  look: Look | null;
  rev: number;
  updatedAt: string;
  updatedBy: string;
  stale: boolean;
}

export interface AdminLooksListing {
  rev: number;
  looks: AdminLookView[];
}

export interface AdminHistoryEntry {
  id: number;
  savedAt: string;
  savedBy: string;
  /** True for the row written when an override was removed. */
  reset: boolean;
  look: Look | null;
}

// ---------------------------------------------------------------- client

export interface LooksApi {
  getLooks(etag?: string | null): Promise<LooksFetch>;
  getMyLook(): Promise<MyLook>;
  saveMyLook(look: Look, rev: number): Promise<SavedLook>;
  resetMyLook(): Promise<ResetLook>;
  adminList(): Promise<AdminLooksListing>;
  adminHistory(slug: string): Promise<{ slug: string; history: AdminHistoryEntry[] }>;
  /** `rev` is optional: without it the server replaces whatever is stored. */
  adminSave(slug: string, look: Look, rev?: number): Promise<SavedLook>;
  adminReset(slug: string): Promise<ResetLook>;
  adminRestore(slug: string, historyId: number): Promise<SavedLook>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asIssues(value: unknown): ValidationIssue[] {
  if (!Array.isArray(value)) return [];
  const out: ValidationIssue[] = [];
  for (const item of value) {
    if (isRecord(item) && typeof item.path === 'string' && typeof item.message === 'string') {
      out.push({
        path: item.path,
        code: typeof item.code === 'string' ? item.code : 'invalid',
        message: item.message
      } as ValidationIssue);
    }
  }
  return out;
}

async function readPayload(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** Turn a non-2xx response into a LooksApiError. */
function toError(status: number, payload: unknown): LooksApiError {
  const record = isRecord(payload) ? payload : {};
  const code = typeof record.error === 'string' ? record.error : 'request_failed';
  const message = typeof record.message === 'string' ? record.message : `Request failed (${status}).`;
  return new LooksApiError(status, code, message, {
    errors: asIssues(record.errors),
    rev: typeof record.rev === 'number' ? record.rev : null,
    look: isRecord(record.look) ? (record.look as unknown as Look) : record.look === null ? null : undefined
  });
}

function bad(what: string): LooksApiError {
  return new LooksApiError(502, 'bad_response', `The server sent an unexpected answer (${what}).`);
}

function num(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw bad(what);
  return value;
}

function lookOrNull(value: unknown, what: string): Look | null {
  if (value === null || value === undefined) return null;
  if (!isRecord(value)) throw bad(what);
  return value as unknown as Look;
}

function parseSaved(payload: unknown): SavedLook {
  if (!isRecord(payload) || typeof payload.slug !== 'string' || !isRecord(payload.look)) throw bad('saved look');
  return {
    slug: payload.slug,
    look: payload.look as unknown as Look,
    rev: num(payload.rev, 'rev'),
    looksRev: num(payload.looksRev, 'looksRev')
  };
}

function parseReset(payload: unknown): ResetLook {
  if (!isRecord(payload) || typeof payload.slug !== 'string') throw bad('reset');
  return {
    slug: payload.slug,
    default: lookOrNull(payload.default, 'default'),
    rev: 0,
    looksRev: num(payload.looksRev, 'looksRev')
  };
}

export function createLooksApi(fetchImpl?: FetchLike): LooksApi {
  const doFetch: FetchLike =
    fetchImpl ?? ((input, init) => (globalThis.fetch as typeof fetch)(input, init));

  async function call(
    path: string,
    init: RequestInit & { allow304?: boolean } = {}
  ): Promise<{ status: number; payload: unknown; headers: Headers }> {
    const { allow304, ...rest } = init;
    const headers = new Headers(rest.headers);
    if (rest.body !== undefined && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const method = (rest.method ?? 'GET').toUpperCase();
    if (method !== 'GET' && typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new LooksApiError(0, 'offline', LOOKS_OFFLINE_MESSAGE);
    }
    let response: Response;
    try {
      response = await doFetch(path, { credentials: 'same-origin', ...rest, headers });
    } catch {
      throw new LooksApiError(0, 'offline', LOOKS_OFFLINE_MESSAGE);
    }
    if (allow304 && response.status === 304) {
      return { status: 304, payload: null, headers: response.headers };
    }
    const payload = await readPayload(response);
    if (!response.ok) throw toError(response.status, payload);
    return { status: response.status, payload, headers: response.headers };
  }

  const json = (body: unknown): string => JSON.stringify(body);
  const seg = (value: string): string => encodeURIComponent(value);

  return {
    async getLooks(etag) {
      const headers: Record<string, string> = {};
      if (etag) headers['If-None-Match'] = etag;
      const { status, payload, headers: out } = await call('/api/looks', { headers, allow304: true });
      const newTag = out.get('ETag');
      if (status === 304) return { notModified: true, etag: newTag ?? etag ?? null };
      if (!isRecord(payload) || !isRecord(payload.looks)) throw bad('looks listing');
      return {
        notModified: false,
        etag: newTag,
        listing: { rev: num(payload.rev, 'rev'), looks: payload.looks as unknown as Record<string, Look> }
      };
    },

    async getMyLook() {
      const { payload } = await call('/api/me/look', { cache: 'no-store' });
      if (!isRecord(payload) || typeof payload.slug !== 'string') throw bad('my look');
      return {
        slug: payload.slug,
        override: lookOrNull(payload.override, 'override'),
        default: lookOrNull(payload.default, 'default'),
        stale: payload.stale === true,
        rev: num(payload.rev, 'rev')
      };
    },

    async saveMyLook(look, rev) {
      const { payload } = await call('/api/me/look', {
        method: 'PUT',
        headers: { 'If-Match': String(rev) },
        body: json(look)
      });
      return parseSaved(payload);
    },

    async resetMyLook() {
      const { payload } = await call('/api/me/look', { method: 'DELETE' });
      return parseReset(payload);
    },

    async adminList() {
      const { payload } = await call('/api/admin/looks', { cache: 'no-store' });
      if (!isRecord(payload) || !Array.isArray(payload.looks)) throw bad('admin listing');
      return { rev: num(payload.rev, 'rev'), looks: payload.looks as AdminLookView[] };
    },

    async adminHistory(slug) {
      const { payload } = await call(`/api/admin/looks/${seg(slug)}/history`, { cache: 'no-store' });
      if (!isRecord(payload) || !Array.isArray(payload.history)) throw bad('history');
      return { slug, history: payload.history as AdminHistoryEntry[] };
    },

    async adminSave(slug, look, rev) {
      const headers: Record<string, string> = {};
      if (rev !== undefined) headers['If-Match'] = String(rev);
      const { payload } = await call(`/api/admin/looks/${seg(slug)}`, {
        method: 'PUT',
        headers,
        body: json(look)
      });
      return parseSaved(payload);
    },

    async adminReset(slug) {
      const { payload } = await call(`/api/admin/looks/${seg(slug)}`, { method: 'DELETE' });
      return parseReset(payload);
    },

    async adminRestore(slug, historyId) {
      const { payload } = await call(`/api/admin/looks/${seg(slug)}/restore/${historyId}`, { method: 'POST' });
      return parseSaved(payload);
    }
  };
}
