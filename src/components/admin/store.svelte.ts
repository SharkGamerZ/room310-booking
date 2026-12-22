/**
 * The state every section of the admin page shares: the sign-in, the data of /api/admin/data, one place for
 * busy, error and toast, the confirmation dialog, the pending Pi pairings, and the route (the URL hash).
 * Lives in the admin chunk only.
 */
import { api, ApiError, type AdminData, type AdminDisplay, type WhiteboardSave } from '../../lib/api';
import { DEFAULT_SECTION, hashFor, isSectionKey, parseHash, type Route, type SectionKey } from '../../lib/admin-nav';

export interface PresenceView {
  available: boolean;
  message?: string;
  date: string;
  today: string;
  pairings: Array<{ id: string; code: string; deviceName: string; createdAt: string; expiresAt: string }>;
  tokens: Array<{ id: string; deviceName: string; createdAt: string; lastUsedAt: string | null; revokedAt: string | null }>;
  diagnostics: { text: string; at: string; stale: boolean } | null;
  enrolled: Array<{ name: string; laptops: number }>;
  seen: Array<{ name: string; first: string; last: string }>;
  notSeen: Array<{ name: string; seat: number; from: number; to: number }>;
  notEnrolled: number;
  retentionDays: number;
}

export interface AskOptions {
  title: string;
  body: string;
  confirm: string;
  danger?: boolean;
}

const LAST_SECTION_KEY = 'room310.admin.section';
export const SESSION_ENDED = 'The admin session ended. Unlock the admin page again.';

export function messageOf(value: unknown): string {
  return value instanceof Error ? value.message : 'Something went wrong.';
}

class AdminStore {
  authed = $state<boolean | null>(null);
  data = $state<AdminData | null>(null);
  busy = $state(false);
  error = $state('');
  notice = $state('');
  display = $state<AdminDisplay | null>(null);
  boardSaves = $state<WhiteboardSave[]>([]);
  presence = $state<PresenceView | null>(null);
  route = $state<Route>({ section: DEFAULT_SECTION, arg: '' });
  question = $state<(AskOptions & { resolve: (answer: boolean) => void }) | null>(null);

  #toastTimer: ReturnType<typeof setTimeout> | undefined;

  /** People waiting for the admin: Pi pairings to approve. Feeds the badge of the Office tab. */
  get pending(): number {
    return this.presence?.available ? this.presence.pairings.length : 0;
  }

  say(message: string): void {
    this.notice = message;
    if (this.#toastTimer) clearTimeout(this.#toastTimer);
    this.#toastTimer = setTimeout(() => {
      this.notice = '';
    }, 3500);
  }

  // ---- sign-in and data ----

  async load(): Promise<void> {
    this.error = '';
    try {
      this.data = await api.adminData();
      this.authed = true;
      void this.loadDisplay();
      void this.loadBoard();
      void this.loadPresence();
    } catch (caught) {
      this.authed = false;
      if (!(caught instanceof ApiError && caught.status === 401)) this.error = messageOf(caught);
    }
  }

  async login(code: string): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    this.error = '';
    try {
      await api.adminLogin(code);
      await this.load();
      return true;
    } catch (caught) {
      this.error = messageOf(caught);
      return false;
    } finally {
      this.busy = false;
    }
  }

  async lock(): Promise<void> {
    await api.adminLogout().catch(() => undefined);
    this.#forget();
  }

  /** Ends the admin session of every browser, this one too. Stays open and says so when that failed. */
  async lockEverywhere(): Promise<void> {
    this.error = '';
    try {
      await api.adminLogout(true);
      this.#forget();
    } catch (caught) {
      // A session that was already over could not lock the others: back to the code, with the server's reason.
      if (caught instanceof ApiError && caught.status === 401) this.#forget();
      this.error = messageOf(caught);
    }
  }

  #forget(): void {
    this.authed = false;
    this.data = null;
    this.presence = null;
  }

  /** Reloads the lists after a change. A failure keeps the old data and shows the error. */
  async refresh(): Promise<void> {
    try {
      this.data = await api.adminData();
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) this.authed = false;
      else this.error = messageOf(caught);
    }
  }

  /**
   * One change: guards against a double tap, shows the error, reloads the data. `done` is the toast.
   * Returns the result, or undefined when it failed.
   */
  async run<T>(task: () => Promise<T>, done?: string | ((result: T) => string)): Promise<T | undefined> {
    if (this.busy) return undefined;
    this.busy = true;
    this.error = '';
    try {
      const result = await task();
      if (done) this.say(typeof done === 'function' ? done(result) : done);
      await this.refresh();
      return result;
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) this.authed = false;
      else this.error = messageOf(caught);
      await this.refresh();
      return undefined;
    } finally {
      this.busy = false;
    }
  }

  // ---- side data ----

  async loadDisplay(): Promise<void> {
    try {
      this.display = await api.adminDisplay();
    } catch {
      this.display = null;
    }
  }

  async loadBoard(): Promise<void> {
    try {
      this.boardSaves = (await api.adminWhiteboard()).saves;
    } catch {
      this.boardSaves = [];
    }
  }

  async loadPresence(): Promise<void> {
    try {
      const body = await adminFetch<PresenceView>('/api/admin/presence');
      this.presence = body;
    } catch {
      /* Keep what we had: the Office section shows its own error. */
    }
  }

  // ---- confirmation ----

  /** A confirmation in the page (not the browser's alert). Resolves true when the admin confirms. */
  ask(options: AskOptions): Promise<boolean> {
    return new Promise((resolve) => {
      this.question?.resolve(false);
      this.question = { ...options, resolve };
    });
  }

  answer(value: boolean): void {
    const current = this.question;
    this.question = null;
    current?.resolve(value);
  }

  // ---- route ----

  go(section: SectionKey, arg = ''): void {
    const next = hashFor(section, arg);
    if (window.location.hash === next) return;
    window.location.hash = next;
  }

  /** Reads the hash (or the last section when there is none), and keeps listening. Returns the cleanup. */
  startRouting(): () => void {
    const read = (): void => {
      if (window.location.hash === '' || window.location.hash === '#') {
        let last = '';
        try {
          last = window.localStorage.getItem(LAST_SECTION_KEY) ?? '';
        } catch {
          /* private mode: no memory */
        }
        if (isSectionKey(last) && last !== DEFAULT_SECTION) {
          window.history.replaceState(null, '', hashFor(last));
        }
      }
      this.route = parseHash(window.location.hash);
      try {
        window.localStorage.setItem(LAST_SECTION_KEY, this.route.section);
      } catch {
        /* ignore */
      }
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }

  dispose(): void {
    if (this.#toastTimer) clearTimeout(this.#toastTimer);
  }
}

export const admin = new AdminStore();

/** fetch for the admin endpoints that api.ts does not wrap: JSON in and out, one error message. */
export async function adminFetch<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...rest,
    headers: json === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
    body: json === undefined ? rest.body : JSON.stringify(json)
  });
  const body = (await response.json().catch(() => ({}))) as T & { message?: string };
  if (response.status === 401) {
    admin.authed = false;
    throw new ApiError(401, 'admin_required', SESSION_ENDED);
  }
  if (!response.ok) throw Object.assign(new Error(body.message ?? `Request failed (${response.status}).`), body);
  return body;
}
