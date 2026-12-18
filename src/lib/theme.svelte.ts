/**
 * Light / dark colour scheme. Follows prefers-color-scheme until the person
 * presses the toggle; the choice is remembered on this device. The resolved
 * scheme is written to <html data-theme>, which the tokens in app.css read.
 * index.html applies the stored choice before first paint.
 */
export type Scheme = 'light' | 'dark';
/** What the person picked: a fixed scheme, or 'auto' to follow the device. */
export type Mode = Scheme | 'auto';

/** Not 'room310.theme': that key holds the 3D room's Pixel/3D style. */
const KEY = 'room310.colors';

function stored(): Scheme | null {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

function system(): Scheme {
  if (typeof matchMedia !== 'function') return 'light';
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

class ThemeState {
  choice = $state<Scheme | null>(typeof window === 'undefined' ? null : stored());
  systemScheme = $state<Scheme>(typeof window === 'undefined' ? 'light' : system());
  scheme = $derived<Scheme>(this.choice ?? this.systemScheme);
  mode = $derived<Mode>(this.choice ?? 'auto');

  constructor() {
    if (typeof window === 'undefined') return;
    const query = matchMedia('(prefers-color-scheme: dark)');
    query.addEventListener('change', () => {
      this.systemScheme = system();
      this.apply();
    });
    this.apply();
  }

  apply(): void {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.theme = this.scheme;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) meta.content = this.scheme === 'dark' ? '#131715' : '#EDE9E1';
  }

  /** One tap on the light / dark / auto switch. Auto forgets the stored choice and follows the device. */
  set(mode: Mode): void {
    this.choice = mode === 'auto' ? null : mode;
    try {
      if (this.choice === null) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, this.choice);
    } catch {
      // Private mode: the choice lasts for this page only.
    }
    this.apply();
  }
}

export const theme = new ThemeState();
