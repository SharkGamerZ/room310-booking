/**
 * Which view the phone opens: the 3D room or the 2D plan.
 *
 * The person's last choice (per browser, localStorage) wins. Without one the phone
 * opens the 3D room when the browser has WebGL2 and the device is not a low-memory
 * or data-saving one; otherwise the plan, which stays one tap away either way.
 */
export type PhoneView = 'room' | 'plan';

export const PHONE_VIEW_KEY = 'room310.phoneView';

/** The bits of `navigator` the default looks at (all optional: browsers differ). */
export interface PhoneHints {
  deviceMemory?: number;
  connection?: { saveData?: boolean };
}

type ReadStorage = Pick<Storage, 'getItem'>;
type WriteStorage = Pick<Storage, 'setItem'>;

/** A device with less than 4 GB of memory, or one that asked to save data, opens on the plan. */
export function lowEndDevice(hints: PhoneHints): boolean {
  if (hints.connection?.saveData === true) return true;
  const memory = hints.deviceMemory;
  return typeof memory === 'number' && Number.isFinite(memory) && memory < 4;
}

export function storedPhoneView(storage: ReadStorage | null): PhoneView | null {
  try {
    const value = storage?.getItem(PHONE_VIEW_KEY);
    return value === 'room' || value === 'plan' ? value : null;
  } catch {
    return null;
  }
}

export function rememberPhoneView(storage: WriteStorage | null, view: PhoneView): void {
  try {
    storage?.setItem(PHONE_VIEW_KEY, view);
  } catch {
    // Private mode or blocked storage: the choice holds for this page load only.
  }
}

/** The view to open with. `webgl2` is whether the browser can draw the room at all. */
export function resolvePhoneView(storage: ReadStorage | null, hints: PhoneHints, webgl2: boolean): PhoneView {
  if (!webgl2) return 'plan';
  return storedPhoneView(storage) ?? (lowEndDevice(hints) ? 'plan' : 'room');
}

export function browserStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function browserHints(): PhoneHints {
  if (typeof navigator === 'undefined') return {};
  const nav = navigator as Navigator & PhoneHints;
  return { deviceMemory: nav.deviceMemory, connection: nav.connection };
}
