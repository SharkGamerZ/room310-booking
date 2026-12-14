/**
 * Self-reload of /tv2d after a deploy. The kiosk runs the page for days and never presses F5, so a new
 * deploy would stay invisible. /api/tv/pi carries the deployed build (`build`, the same stamp the page
 * was built with: dist/version.json sha, Worker var GIT_SHA); when it differs from the page's own, the
 * page reloads once. Safety rules, so a broken deploy cannot turn into a reload loop:
 *   - the live build must be non-empty and the page's own build must be a real stamp (not "dev");
 *   - at most one reload per 10 minutes, remembered in sessionStorage (it survives location.reload());
 *   - never while the pairing code is being typed.
 */

export const RELOAD_STAMP_KEY = 'room310-tv2d-reload-at';
export const MIN_RELOAD_GAP_MS = 10 * 60 * 1000;
/** A random wait before reloading, so the page load does not meet the Cloudflare cache warm-up. */
export const RELOAD_DELAY_MIN_MS = 5_000;
export const RELOAD_DELAY_MAX_MS = 30_000;

export interface ReloadInput {
  /** The build this page was built with. */
  own: string;
  /** The build the server reported, undefined on an older server. */
  live: string | null | undefined;
  now: number;
  /** When this tab last reloaded itself (ms since epoch), null when it has not. */
  lastReloadAt: number | null;
  /** The pairing form is shown or a text field has the focus. */
  typing: boolean;
}

/** A page built outside `vite build` (or from a tree with no git) has no stamp worth comparing. */
function isStamp(build: string | null | undefined): build is string {
  return typeof build === 'string' && build !== '' && build !== 'dev' && build !== 'unknown';
}

export function shouldReload(input: ReloadInput): boolean {
  if (!isStamp(input.own) || !isStamp(input.live) || input.live === input.own) return false;
  if (input.typing) return false;
  if (input.lastReloadAt !== null && input.now - input.lastReloadAt < MIN_RELOAD_GAP_MS) return false;
  return true;
}

/** A random delay in [min, max); `random` is Math.random or a fixed value in tests. */
export function reloadDelay(random: () => number = Math.random): number {
  return RELOAD_DELAY_MIN_MS + Math.floor(random() * (RELOAD_DELAY_MAX_MS - RELOAD_DELAY_MIN_MS));
}

/** When this tab last reloaded itself, null when it has not. Throws when storage is blocked. */
export function readLastReload(storage: Pick<Storage, 'getItem'>): number | null {
  const value = Number(storage.getItem(RELOAD_STAMP_KEY));
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function writeLastReload(storage: Pick<Storage, 'setItem'>, now: number): void {
  storage.setItem(RELOAD_STAMP_KEY, String(now));
}

/** True while the pairing form is up or a text field has the focus (an iframe's own document counts). */
export function isTyping(doc: Document, pairing: boolean): boolean {
  if (pairing) return true;
  const el = doc.activeElement;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable === true;
}

export interface ReloadEnv {
  own: string;
  /** sessionStorage, or null when the browser blocks it. */
  storage: Storage | null;
  now: () => number;
  random: () => number;
  reload: () => void;
  isTyping: () => boolean;
  setTimer: (fn: () => void, ms: number) => number;
  clearTimer: (id: number) => void;
}

/**
 * Called with `build` of every successful poll. Schedules at most one pending reload; when the timer fires
 * the checks run again (the page may have started a pairing in the meantime) and the stamp is written
 * before the reload, so the guard also holds if the reloaded page is still the old build.
 */
export class BuildWatch {
  private timer = 0;

  constructor(private readonly env: ReloadEnv) {}

  check(live: string | null | undefined): void {
    if (this.timer) return;
    if (!this.allowed(live)) return;
    this.timer = this.env.setTimer(() => {
      this.timer = 0;
      if (!this.allowed(live)) return; // the next poll asks again
      try {
        writeLastReload(this.env.storage as Storage, this.env.now());
      } catch {
        return; // cannot remember the reload: do not reload
      }
      this.env.reload();
    }, reloadDelay(this.env.random));
  }

  destroy(): void {
    if (this.timer) this.env.clearTimer(this.timer);
    this.timer = 0;
  }

  private allowed(live: string | null | undefined): boolean {
    const storage = this.env.storage;
    // No usable sessionStorage means no 10-minute guard across the reload: then never reload (a broken
    // deploy could loop). The kiosk's Chromium has storage.
    if (!storage) return false;
    let lastReloadAt: number | null;
    try {
      lastReloadAt = readLastReload(storage);
    } catch {
      return false;
    }
    return shouldReload({
      own: this.env.own,
      live,
      now: this.env.now(),
      lastReloadAt,
      typing: this.env.isTyping()
    });
  }
}
