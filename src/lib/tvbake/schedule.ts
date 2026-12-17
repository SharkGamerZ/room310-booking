/**
 * When the sprite baker runs, kept tiny on purpose: this is the only part of src/lib/tvbake that the main chunk
 * holds. Everything heavy (the room render, the cut-out, the upload) is behind the dynamic imports below and is only
 * downloaded when the Worker says a look still has no sprite.
 *
 *   - `scheduleBake()`: the room page calls it once the room is drawn. A few seconds later, when the browser is idle,
 *     it asks the Worker which current looks lack a sprite and draws a couple (run.ts bakeMissing). At most once every
 *     10 minutes per browser, never on a metered connection or a device with less than 4 GB of memory.
 *   - `bakeAfterSave(look)`: the looks store calls it after a person saved their own look in the editor.
 */
import type { Look } from '../characters/types';

const STORAGE_KEY = 'room310.tvbake.at';
const EVERY_MS = 10 * 60 * 1000;
/** Let the room page settle first. */
const START_DELAY_MS = 6000;

interface Connection {
  saveData?: boolean;
}

/** Chrome tells how much memory the device has (GB, rounded down): a small phone should not draw 45 big frames. */
const MIN_MEMORY_GB = 4;

function throttled(): boolean {
  try {
    const last = Number(window.localStorage.getItem(STORAGE_KEY) ?? '0');
    if (Number.isFinite(last) && Date.now() - last < EVERY_MS) return true;
    window.localStorage.setItem(STORAGE_KEY, String(Date.now()));
  } catch {
    // No storage (private window): ask each time the page loads.
  }
  return false;
}

function whenIdle(callback: () => void): void {
  const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => void })
    .requestIdleCallback;
  if (typeof idle === 'function') idle(callback, { timeout: 30_000 });
  else window.setTimeout(callback, 0);
}

let scheduled = false;

export function scheduleBake(): void {
  if (scheduled || typeof window === 'undefined') return;
  const connection = (navigator as unknown as { connection?: Connection }).connection;
  if (connection?.saveData) return;
  const memory = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
  if (memory !== undefined && memory < MIN_MEMORY_GB) return;
  scheduled = true;
  window.setTimeout(() => {
    whenIdle(() => {
      if (document.hidden || throttled()) {
        scheduled = false;
        return;
      }
      void import('./run').then(({ bakeMissing }) => bakeMissing()).finally(() => {
        scheduled = false;
      });
    });
  }, START_DELAY_MS);
}

export function bakeAfterSave(look: Look): void {
  if (typeof window === 'undefined') return;
  // Give the Worker a moment to settle the save, then draw while the editor is still open.
  window.setTimeout(() => {
    whenIdle(() => {
      void import('./run').then(({ bakeSaved }) => bakeSaved(look));
    });
  }, 1500);
}
