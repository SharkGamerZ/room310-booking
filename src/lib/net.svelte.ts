/**
 * Connection state. `offline` is true while the app shows data the service
 * worker kept from the last visit (header X-Room310-Offline) or the browser
 * says there is no network. Everything is read-only then.
 */
class NetState {
  offline = $state(typeof navigator !== 'undefined' && navigator.onLine === false);
  /** True while the last answer came from the offline copy. */
  fromCache = $state(false);
  /** Set once the app was installed or can be. */
  installPrompt = $state<{ prompt: () => Promise<unknown> } | null>(null);

  constructor() {
    if (typeof window === 'undefined') return;
    window.addEventListener('offline', () => {
      this.offline = true;
    });
    window.addEventListener('online', () => {
      this.offline = false;
    });
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      this.installPrompt = event as unknown as { prompt: () => Promise<unknown> };
    });
    window.addEventListener('appinstalled', () => {
      this.installPrompt = null;
    });
  }

  markResponse(fromCache: boolean): void {
    this.fromCache = fromCache;
    this.offline = fromCache || (typeof navigator !== 'undefined' && navigator.onLine === false);
  }
}

export const net = new NetState();

export const OFFLINE_MESSAGE = 'You are offline. Booking needs a connection; the plan shows what was loaded last.';
