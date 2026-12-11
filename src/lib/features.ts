/**
 * Feature flags.
 *
 * SHOW_ROOM_3D: the 3D (Habbo) room is on for everybody and is the default view; the 2D
 * Plan toggle stays, and a browser without WebGL2 falls back to the plan on its own.
 * Per browser opt-out: ?room3d=0 turns the 3D room off in this browser (remembered),
 * ?room3d=1 turns it back on.
 */
const ROOM3D_KEY = 'room310.room3d';

/** The flag from the query string and a storage (null when storage is unavailable). Pure, for tests. */
export function resolveRoom3dFlag(
  search: string,
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): boolean {
  let param: string | null = null;
  try {
    param = new URLSearchParams(search).get('room3d');
  } catch {
    // An unreadable query string is no choice at all.
  }
  try {
    if (param === '0') storage?.setItem(ROOM3D_KEY, '0');
    if (param === '1') storage?.removeItem(ROOM3D_KEY);
  } catch {
    // Private mode: the choice still holds for this page load.
  }
  if (param === '0') return false;
  if (param === '1') return true;
  try {
    return storage?.getItem(ROOM3D_KEY) !== '0';
  } catch {
    return true;
  }
}

function room3dFlag(): boolean {
  let storage: Storage | null = null;
  try {
    storage = window.localStorage;
  } catch {
    // Blocked storage: use the default.
  }
  return resolveRoom3dFlag(window.location.search, storage);
}

export const SHOW_ROOM_3D: boolean = typeof window !== 'undefined' && room3dFlag();

/**
 * CUSTOM-E4 (1/22): the character editor ("Edit my character", the admin Characters
 * section) and the room showing saved looks through the part assembler.
 *
 * T20: on for everybody. Per browser override, kept so a person can switch it off again:
 * ?editor=0 turns it off in this browser (remembered), ?editor=1 turns it back on.
 */
const EDITOR_KEY = 'room310.characterEditor';

/** The flag from the query string and a storage (null when storage is unavailable). Pure, for tests. */
export function resolveEditorFlag(
  search: string,
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): boolean {
  let param: string | null = null;
  try {
    param = new URLSearchParams(search).get('editor');
  } catch {
    // An unreadable query string is no choice at all.
  }
  try {
    if (param === '0') storage?.setItem(EDITOR_KEY, '0');
    if (param === '1') storage?.removeItem(EDITOR_KEY);
  } catch {
    // Private mode: the choice still holds for this page load.
  }
  if (param === '0') return false;
  if (param === '1') return true;
  try {
    return storage?.getItem(EDITOR_KEY) !== '0';
  } catch {
    return true;
  }
}

function editorFlag(): boolean {
  let storage: Storage | null = null;
  try {
    storage = window.localStorage;
  } catch {
    // Blocked storage: use the default.
  }
  return resolveEditorFlag(window.location.search, storage);
}

export const SHOW_CHARACTER_EDITOR: boolean = typeof window !== 'undefined' && editorFlag();
