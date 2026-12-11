/**
 * Live updates by version polling (no WebSocket, no Durable Object).
 *
 * GET /api/version answers one integer that grows with every change. This
 * poller asks for it on a timer and calls onChange when it moved, so the app
 * can refetch the shown week. It is built to be cheap on the free Cloudflare
 * plan:
 *  - it only polls while the page is visible (nothing in the background);
 *  - every 10 s with +-20 % jitter, 30 s once nothing changed for 5 minutes;
 *  - it polls at once when the page comes back (visibilitychange, focus, online);
 *  - it backs off (x2 up to 60 s) after failures and stops at a daily cap.
 *
 * Kept free of Svelte and of api.ts so it can be unit tested with fake timers.
 */

export interface LiveOptions {
  /** Returns the current version. Default: GET /api/version. */
  fetchVersion?: () => Promise<number>;
  /** True while the page is on screen. Default: document.visibilityState. */
  isVisible?: () => boolean;
  /** Register a "page woke up" callback; returns an unsubscribe function. */
  subscribe?: (wake: () => void) => () => void;
  /** Random numbers in [0, 1) for the jitter. Default Math.random. */
  random?: () => number;
  /** Normal interval. Default 10 000 ms. */
  intervalMs?: number;
  /** Interval after idleAfterMs without a change. Default 30 000 ms. */
  idleIntervalMs?: number;
  /** Idle threshold. Default 5 minutes. */
  idleAfterMs?: number;
  /** Jitter as a fraction of the interval. Default 0.2. */
  jitter?: number;
  /** Longest wait while failing. Default 60 000 ms. */
  maxBackoffMs?: number;
  /** Hard cap on version requests per UTC day. Default 8000. */
  maxPollsPerDay?: number;
}

const DEFAULTS = {
  intervalMs: 10_000,
  idleIntervalMs: 30_000,
  idleAfterMs: 5 * 60_000,
  jitter: 0.2,
  maxBackoffMs: 60_000,
  maxPollsPerDay: 8000
};

/** Two wake-ups closer than this are one (focus and visibilitychange fire together). */
const WAKE_GAP_MS = 1000;

async function defaultFetchVersion(): Promise<number> {
  const response = await fetch('/api/version', {
    credentials: 'same-origin',
    cache: 'no-store'
  });
  if (!response.ok) throw new Error(`version ${response.status}`);
  const body = (await response.json()) as { v?: unknown };
  if (typeof body.v !== 'number') throw new Error('bad version');
  return body.v;
}

function defaultIsVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState === 'visible';
}

function defaultSubscribe(wake: () => void): () => void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return () => undefined;
  }
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('focus', wake);
  window.addEventListener('online', wake);
  return () => {
    document.removeEventListener('visibilitychange', wake);
    window.removeEventListener('focus', wake);
    window.removeEventListener('online', wake);
  };
}

/**
 * Start polling. onChange runs when the version differs from the last one seen
 * (the first answer is only the baseline). Returns a function that stops it.
 */
export function startLiveUpdates(
  onChange: (version: number) => void,
  options: LiveOptions = {}
): () => void {
  const config = { ...DEFAULTS, ...options };
  const fetchVersion = options.fetchVersion ?? defaultFetchVersion;
  const isVisible = options.isVisible ?? defaultIsVisible;
  const subscribe = options.subscribe ?? defaultSubscribe;
  const random = options.random ?? Math.random;

  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight = false;
  let lastVersion: number | null = null;
  let lastActivity = Date.now();
  let lastPollAt = Number.NEGATIVE_INFINITY;
  let failures = 0;
  let day = new Date().toISOString().slice(0, 10);
  let pollsToday = 0;

  function clearTimer(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }

  function nextDelay(): number {
    const idle = Date.now() - lastActivity >= config.idleAfterMs;
    let base = idle ? config.idleIntervalMs : config.intervalMs;
    if (failures > 0) {
      base = Math.min(config.maxBackoffMs, base * 2 ** failures);
    }
    const factor = 1 + (random() * 2 - 1) * config.jitter;
    return Math.max(1000, Math.round(base * factor));
  }

  function schedule(): void {
    clearTimer();
    if (stopped || !isVisible()) return;
    timer = setTimeout(() => void poll(), nextDelay());
  }

  function underCap(): boolean {
    const today = new Date().toISOString().slice(0, 10);
    if (today !== day) {
      day = today;
      pollsToday = 0;
    }
    return pollsToday < config.maxPollsPerDay;
  }

  async function poll(): Promise<void> {
    clearTimer();
    if (stopped || inFlight || !isVisible()) return;
    if (!underCap()) {
      // Daily cap reached: look again in a minute (the day may have changed).
      timer = setTimeout(() => void poll(), 60_000);
      return;
    }
    inFlight = true;
    pollsToday += 1;
    lastPollAt = Date.now();
    try {
      const version = await fetchVersion();
      failures = 0;
      if (lastVersion === null) {
        lastVersion = version;
      } else if (version !== lastVersion) {
        lastVersion = version;
        lastActivity = Date.now();
        if (!stopped) onChange(version);
      }
    } catch {
      failures = Math.min(failures + 1, 6);
    } finally {
      inFlight = false;
    }
    schedule();
  }

  function wake(): void {
    if (stopped) return;
    if (!isVisible()) {
      clearTimer();
      return;
    }
    // The person is back: treat it as activity, and ask now.
    lastActivity = Date.now();
    failures = 0;
    if (Date.now() - lastPollAt < WAKE_GAP_MS) {
      schedule(); // asked a moment ago: only pick up the new (faster) pace
      return;
    }
    void poll();
  }

  const unsubscribe = subscribe(wake);
  if (isVisible()) void poll();

  return () => {
    stopped = true;
    clearTimer();
    unsubscribe();
  };
}
