/**
 * What the room needs to show saved looks (task E4). T20: independent of the editor flag, because
 * the people are always assembled from looks.
 */

import type { AvatarLooks } from '../room3d/avatar';

/**
 * Extra `mountRoom` options: the habbo people assembled from parts, drawn from the looks store
 * (repo defaults plus saved overrides). The defaults and the overrides are fetched first so the
 * first frame already has the right people.
 */
export async function roomLooksOptions(): Promise<{ assembled?: boolean; looks?: AvatarLooks }> {
  const { looks } = await import('./store');
  await Promise.all([looks.loadDefaults(), looks.refresh()]);
  return { assembled: true, looks };
}

/**
 * The week payload carries `looksRev`, the global looks revision. When it moved, somebody saved or
 * reset a look: the store refetches and the room rebuilds only the people whose look changed.
 */
export function noteWeekLooks(week: unknown): void {
  if (week === null || typeof week !== 'object') return;
  const rev = (week as { looksRev?: unknown }).looksRev;
  if (typeof rev !== 'number') return;
  void import('./store').then(({ looks }) => looks.noteLooksRev(rev));
}
