/**
 * The lazy entry of the sprite baker (loaded with a dynamic import, see schedule.ts): asks the Worker which
 * current looks have no sprite for the office screen, draws a few of them in this browser (src/lib/tvbake/bake.ts)
 * and uploads them (worker/tv-sprites.ts). A bake takes several seconds of the GPU, so it is spread out:
 * never more than MAX_PER_VISIT looks per page load, one at a time, and only while the tab is in front.
 */
import type { Look } from '../characters/types';
import { bakeHash, type BakeKind } from './geometry';
import type { BakedLook } from './bake';

/** Most looks drawn in one page load. */
export const MAX_PER_VISIT = 2;

interface MissingBody {
  missing?: Array<{ hash: string; slug: string }>;
}

export type UploadResult = 'stored' | 'exists' | 'refused' | 'failed';

async function upload(hash: string, kind: BakeKind, body: Blob): Promise<UploadResult> {
  try {
    const response = await fetch(`/api/tv/sprite/${hash}/${kind}`, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'content-type': 'image/png' },
      body
    });
    if (response.ok) return 'stored';
    if (response.status === 409) return 'exists';
    return response.status >= 400 && response.status < 500 ? 'refused' : 'failed';
  } catch {
    return 'failed';
  }
}

/** Upload both atlases of a baked look; true when the Worker now has both. */
export async function uploadBaked(baked: BakedLook): Promise<boolean> {
  for (const kind of ['seat', 'walk'] as const) {
    const result = await upload(baked.hash, kind, baked[kind]);
    if (result === 'refused' || result === 'failed') return false;
  }
  return true;
}

let busy = false;

/** The looks the Worker has no complete sprite for (empty when this visitor cannot upload). */
async function fetchMissing(): Promise<Array<{ hash: string; slug: string }>> {
  const response = await fetch('/api/tv/sprites/missing', { credentials: 'same-origin', cache: 'no-store' });
  if (!response.ok) return [];
  const body = (await response.json()) as MissingBody;
  return Array.isArray(body.missing) ? body.missing : [];
}

async function bakeOne(look: Look, looks: Readonly<Record<string, Look>>, cancelled: () => boolean): Promise<boolean> {
  const { bakeLook } = await import('./bake');
  const baked = await bakeLook(look, looks, { cancelled });
  return uploadBaked(baked);
}

/** What the page has in its looks store: every effective look by slug. */
async function effectiveLooks(): Promise<Record<string, Look>> {
  const { looks } = await import('../characters/store');
  await looks.loadDefaults();
  return looks.effectiveLooks();
}

/**
 * The idle pass of the room page: bake up to MAX_PER_VISIT of the looks the Worker says are missing.
 * Resolves with how many were uploaded. Never throws.
 */
export async function bakeMissing(): Promise<number> {
  if (busy || document.hidden) return 0;
  busy = true;
  let stored = 0;
  try {
    const missing = await fetchMissing();
    if (missing.length === 0) return 0;
    const looks = await effectiveLooks();
    // Visitors start at different moments but may ask at the same time: shuffle, so they do not all draw the same look.
    const order = [...missing].sort(() => Math.random() - 0.5);
    for (const entry of order) {
      if (stored >= MAX_PER_VISIT || document.hidden) break;
      const look = Object.prototype.hasOwnProperty.call(looks, entry.slug) ? looks[entry.slug] : undefined;
      // Only what this page also resolves to the same hash: a stale look would be a wrong sprite.
      if (!look || bakeHash(look) !== entry.hash) continue;
      try {
        if (await bakeOne(look, looks, () => document.hidden)) stored += 1;
      } catch (error) {
        console.warn('tvbake: could not draw the sprite', error);
        break;
      }
    }
  } catch {
    // Offline or an older server: the next visit asks again.
  } finally {
    busy = false;
  }
  return stored;
}

/** Bake the look the person just saved (the editor calls this through schedule.ts). Never throws. */
export async function bakeSaved(look: Look): Promise<boolean> {
  if (busy) return false;
  busy = true;
  try {
    const looks = await effectiveLooks();
    // The saved look is the effective one now; bake it as the site shows it.
    const current = Object.prototype.hasOwnProperty.call(looks, look.id) ? looks[look.id] : look;
    // Nothing to draw when the Worker already has this look, or the look needs none (it is a pre-rendered one).
    const hash = bakeHash(current);
    if (!(await fetchMissing()).some((entry) => entry.hash === hash)) return false;
    return await bakeOne(current, looks, () => document.hidden);
  } catch (error) {
    console.warn('tvbake: could not draw the sprite', error);
    return false;
  } finally {
    busy = false;
  }
}
