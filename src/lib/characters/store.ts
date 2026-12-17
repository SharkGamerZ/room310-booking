/**
 * Looks store (spec 8.3): the saved overrides from D1, the repo defaults, and "my look".
 *
 * `effectiveLook(slug) = overrides[slug] ?? defaults[slug] ?? guest`. The store is a plain
 * `svelte/store` writable (no runes), so it works in .ts files, tests and the room code alike.
 *
 * How it stays current:
 *  - `refresh()` asks GET /api/looks with the last ETag; a 304 changes nothing.
 *  - `noteLooksRev(n)` is the cheap hook for anything that already carries the global looks revision
 *    (the version poll, a week payload, a save answer): when `n` differs from the revision the store
 *    last saw it refreshes, otherwise it does nothing.
 *  - `changedSlugs` tells the room which avatars to rebuild (look hash differs, `renderHash`).
 *
 * Saving needs the revision of my override (If-Match). `loadMe()` reads it; `saveMine()` uses it and
 * keeps it current. On a 409 the store holds the server's look and revision in `conflict` and returns
 * `{ ok: false, kind: 'conflict' }`; the editor then calls `saveMine(look, { overwrite: true })`
 * ("Keep mine") or `adoptConflict()` ("Use theirs").
 */

import { get, writable, type Readable } from 'svelte/store';
import { bakeAfterSave } from '../tvbake/schedule';
import {
  createLooksApi,
  LooksApiError,
  type FetchLike,
  type LooksApi,
  type MyLook,
  type SavedLook
} from './api';
import { renderHash } from './hash';
import { GUEST_SLUG } from './roster';
import type { CharactersFile, Look, ValidationIssue } from './types';

export interface LooksConflict {
  /** Revision of the server's copy; the next save with `overwrite` uses it. */
  rev: number;
  /** The server's copy (null when it was reset in the meantime). */
  look: Look | null;
}

export interface LooksState {
  /** True once the first listing or the defaults arrived. */
  loaded: boolean;
  /** Saved overrides by slug. */
  overrides: Readonly<Record<string, Look>>;
  /** Repo defaults by slug (public/room3d/habbo/characters.json). */
  defaults: Readonly<Record<string, Look>>;
  /** Global looks revision last seen (0 before the first listing). */
  rev: number;
  etag: string | null;
  /** My slug, override, default and revision; null until `loadMe()` answered. */
  me: MyLook | null;
  conflict: LooksConflict | null;
  /** Message of the last failed refresh, for a quiet note; null when fine. */
  error: string | null;
  /** True while a save or reset is running. */
  saving: boolean;
}

export type SaveResult =
  | { ok: true; slug: string; look: Look; rev: number }
  | { ok: false; kind: 'conflict'; conflict: LooksConflict; message: string }
  | { ok: false; kind: 'invalid'; errors: ValidationIssue[]; message: string }
  | { ok: false; kind: 'rate_limited' | 'offline' | 'signed_out' | 'no_me' | 'error'; message: string };

export type ResetResult =
  | { ok: true; slug: string; look: Look | null }
  | { ok: false; kind: 'rate_limited' | 'offline' | 'signed_out' | 'no_me' | 'error'; message: string };

export interface LooksStoreOptions {
  api?: LooksApi;
  fetchImpl?: FetchLike;
  /** Initial defaults. Without them `loadDefaults()` fetches the file. */
  defaults?: Readonly<Record<string, Look>>;
  /** Where the repo defaults live. */
  defaultsUrl?: string;
  /** Called with the look the server stored after the signed-in person saved their own look. */
  onSaved?: (look: Look) => void;
}

export const DEFAULTS_URL = '/room3d/habbo/characters.json';

/** What the server stores: the repo-only fields are not accepted by the API. */
export function toStoredLook(look: Look): Look {
  const { $schema: _schema, github: _github, consent: _consent, ...rest } = look;
  void _schema;
  void _github;
  void _consent;
  return rest;
}

/** Slugs whose 3D person differs between two looks maps (added, removed or changed). */
export function changedSlugs(
  before: Readonly<Record<string, Look>>,
  after: Readonly<Record<string, Look>>
): string[] {
  const slugs = new Set([...Object.keys(before), ...Object.keys(after)]);
  const out: string[] = [];
  for (const slug of slugs) {
    const a = Object.prototype.hasOwnProperty.call(before, slug) ? before[slug] : undefined;
    const b = Object.prototype.hasOwnProperty.call(after, slug) ? after[slug] : undefined;
    if (!a || !b || renderHash(a) !== renderHash(b)) out.push(slug);
  }
  return out.sort();
}

function failMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

function classify(error: unknown): { kind: 'rate_limited' | 'offline' | 'signed_out' | 'error'; message: string } {
  if (error instanceof LooksApiError) {
    if (error.isRateLimited) return { kind: 'rate_limited', message: error.message };
    if (error.isOffline) return { kind: 'offline', message: error.message };
    if (error.isSignedOut) return { kind: 'signed_out', message: error.message };
  }
  return { kind: 'error', message: failMessage(error) };
}

export interface LooksStore extends Readable<LooksState> {
  readonly api: LooksApi;
  /** Look to draw for a slug; null only when even the guest default is unknown. */
  effectiveLook(slug: string): Look | null;
  /** effectiveLook for every slug that has a default or an override, plus `guest` when known. */
  effectiveLooks(): Record<string, Look>;
  setDefaults(defaults: Readonly<Record<string, Look>>): void;
  /** Fetch the repo defaults file once (404 or a bad file leaves the defaults empty). */
  loadDefaults(): Promise<void>;
  /** Conditional refetch of every override. Concurrent calls share one request. */
  refresh(): Promise<void>;
  /** Refresh when `looksRev` is not the revision the store has. Returns true if it refreshed. */
  noteLooksRev(looksRev: number | null | undefined): Promise<boolean>;
  loadMe(): Promise<MyLook | null>;
  saveMine(look: Look, options?: { overwrite?: boolean }): Promise<SaveResult>;
  resetMine(): Promise<ResetResult>;
  /** After a conflict: take the server's copy as mine and clear the conflict. */
  adoptConflict(): void;
  /** True when the saved override is based on an older repo default (server flag). */
  isStale(): boolean;
  /** Stale banner, "Keep mine": save the override again so it is based on the new default. */
  keepMine(): Promise<SaveResult>;
  /** Stale banner, "Use the new default": that is `resetMine()`. */
}

export function createLooksStore(options: LooksStoreOptions = {}): LooksStore {
  const api = options.api ?? createLooksApi(options.fetchImpl);
  const defaultsUrl = options.defaultsUrl ?? DEFAULTS_URL;
  const fetchFile: FetchLike =
    options.fetchImpl ?? ((input, init) => (globalThis.fetch as typeof fetch)(input, init));

  const store = writable<LooksState>({
    loaded: options.defaults !== undefined,
    overrides: {},
    defaults: options.defaults ?? {},
    rev: 0,
    etag: null,
    me: null,
    conflict: null,
    error: null,
    saving: false
  });
  const { subscribe, update } = store;
  const read = (): LooksState => get(store);

  /** True once a listing of overrides arrived (a 304 counts, it follows a listing). */
  let listed = false;
  let refreshing: Promise<void> | null = null;
  let defaultsLoading: Promise<void> | null = null;

  /** Write one saved look into the state (own save or admin-free refresh path). */
  function applySaved(saved: SavedLook): void {
    update((state) => ({
      ...state,
      overrides: { ...state.overrides, [saved.slug]: saved.look },
      // `rev` and `etag` stay as they were: the global revision now includes this save and maybe
      // somebody else's just before it, so the next `noteLooksRev` must refetch once.
      me: state.me && state.me.slug === saved.slug
        ? { ...state.me, override: saved.look, rev: saved.rev, stale: false }
        : state.me,
      conflict: null
    }));
  }

  const self: LooksStore = {
    api,
    subscribe,

    effectiveLook(slug) {
      const state = read();
      const has = (record: Readonly<Record<string, Look>>, key: string): Look | undefined =>
        Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
      return has(state.overrides, slug) ?? has(state.defaults, slug) ?? has(state.defaults, GUEST_SLUG) ?? null;
    },

    effectiveLooks() {
      const state = read();
      const out: Record<string, Look> = { ...state.defaults, ...state.overrides };
      return out;
    },

    setDefaults(defaults) {
      update((state) => ({ ...state, defaults, loaded: true }));
    },

    loadDefaults() {
      if (defaultsLoading) return defaultsLoading;
      defaultsLoading = (async () => {
        try {
          const response = await fetchFile(defaultsUrl, { credentials: 'same-origin' });
          if (!response.ok) return;
          const body = (await response.json()) as Partial<CharactersFile> | null;
          const characters = body && typeof body === 'object' ? body.characters : undefined;
          if (characters && typeof characters === 'object') {
            self.setDefaults(characters as Record<string, Look>);
          }
        } catch {
          // The room works without defaults (guest look or nothing): stay quiet.
        } finally {
          defaultsLoading = null;
        }
      })();
      return defaultsLoading;
    },

    refresh() {
      if (refreshing) return refreshing;
      refreshing = (async () => {
        try {
          const result = await api.getLooks(read().etag);
          listed = true;
          if (result.notModified) {
            update((state) => ({ ...state, loaded: true, error: null }));
            return;
          }
          update((state) => ({
            ...state,
            loaded: true,
            overrides: result.listing.looks,
            rev: result.listing.rev,
            etag: result.etag,
            error: null
          }));
        } catch (error) {
          update((state) => ({ ...state, error: failMessage(error) }));
        } finally {
          refreshing = null;
        }
      })();
      return refreshing;
    },

    async noteLooksRev(looksRev) {
      if (typeof looksRev !== 'number' || !Number.isFinite(looksRev)) return false;
      // Before the first listing a refresh is needed whatever the number is.
      if (listed && looksRev === read().rev) return false;
      await self.refresh();
      return true;
    },

    async loadMe() {
      try {
        const me = await api.getMyLook();
        update((state) => ({ ...state, me, error: null }));
        return me;
      } catch (error) {
        update((state) => ({ ...state, error: failMessage(error) }));
        return null;
      }
    },

    async saveMine(look, saveOptions = {}) {
      const state = read();
      if (!state.me) return { ok: false, kind: 'no_me', message: 'Your character is not loaded yet.' };
      const rev = saveOptions.overwrite && state.conflict ? state.conflict.rev : state.me.rev;
      update((current) => ({ ...current, saving: true }));
      try {
        const saved = await api.saveMyLook(toStoredLook(look), rev);
        applySaved(saved);
        if (saved.look) options.onSaved?.(saved.look);
        return { ok: true, slug: saved.slug, look: saved.look, rev: saved.rev };
      } catch (error) {
        if (error instanceof LooksApiError && error.isConflict) {
          const conflict: LooksConflict = { rev: error.rev ?? 0, look: error.look ?? null };
          update((current) => ({ ...current, conflict }));
          return { ok: false, kind: 'conflict', conflict, message: error.message };
        }
        if (error instanceof LooksApiError && error.isInvalidLook) {
          return { ok: false, kind: 'invalid', errors: error.errors, message: error.message };
        }
        return { ok: false, ...classify(error) };
      } finally {
        update((current) => ({ ...current, saving: false }));
      }
    },

    async keepMine() {
      const me = read().me;
      if (!me || !me.override) return { ok: false, kind: 'no_me', message: 'You have no saved look.' };
      return self.saveMine(me.override);
    },

    async resetMine() {
      const state = read();
      if (!state.me) return { ok: false, kind: 'no_me', message: 'Your character is not loaded yet.' };
      update((current) => ({ ...current, saving: true }));
      try {
        const reset = await api.resetMyLook();
        update((current) => {
          const overrides = { ...current.overrides };
          delete overrides[reset.slug];
          return {
            ...current,
            overrides,
            me: current.me ? { ...current.me, override: null, rev: 0, stale: false } : current.me,
            conflict: null
          };
        });
        return { ok: true, slug: reset.slug, look: reset.default };
      } catch (error) {
        // 404 "no override" means the default is already in use: that is a successful reset.
        if (error instanceof LooksApiError && error.status === 404 && error.code === 'no_override') {
          const me = read().me;
          return { ok: true, slug: me?.slug ?? '', look: me?.default ?? null };
        }
        return { ok: false, ...classify(error) };
      } finally {
        update((current) => ({ ...current, saving: false }));
      }
    },

    adoptConflict() {
      update((state) => {
        const conflict = state.conflict;
        if (!conflict || !state.me) return { ...state, conflict: null };
        const overrides = { ...state.overrides };
        if (conflict.look) overrides[state.me.slug] = conflict.look;
        else delete overrides[state.me.slug];
        return {
          ...state,
          overrides,
          me: { ...state.me, override: conflict.look, rev: conflict.rev },
          conflict: null
        };
      });
    },

    isStale() {
      const me = read().me;
      return !!me && me.override !== null && me.stale;
    }
  };

  return self;
}

/** The app-wide store. Tests make their own with `createLooksStore`. */
// A saved look is drawn for the office screen right away (src/lib/tvbake/schedule.ts: lazy, idle).
export const looks: LooksStore = createLooksStore({ onSaved: bakeAfterSave });
