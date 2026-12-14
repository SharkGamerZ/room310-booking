/**
 * First-run intro: when it is due. Lives in the main chunk (a few bytes); the intro itself is a lazy chunk.
 * Shown once per device (the key is set on Skip or Done), never for a shared link, and `?intro=1` replays it.
 */
export const INTRO_KEY = 'room310.intro';

export function introDue(search: string, storage: Pick<Storage, 'getItem'> | null): boolean {
  const query = new URLSearchParams(search);
  if (query.get('intro') === '1') return true;
  if (query.has('d') || query.has('h') || query.has('seat') || storage === null) return false;
  try {
    return storage.getItem(INTRO_KEY) !== '1';
  } catch {
    return false;
  }
}

export function introSeen(): void {
  try {
    localStorage.setItem(INTRO_KEY, '1');
  } catch {
    /* private mode: the intro may come back, that is fine */
  }
}
