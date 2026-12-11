/**
 * Feature flags. The 3D room ships later: while SHOW_ROOM_3D is false the
 * Room/Plan toggle is hidden, the 2D plan is the only view and the RoomView
 * chunk is never requested.
 *
 * Preview: open the app with ?room3d=1 to turn the 3D room on in this browser
 * (remembered), ?room3d=0 to turn it off again. Everyone else keeps the 2D plan.
 */
function previewFlag(): boolean {
  try {
    const param = new URLSearchParams(window.location.search).get('room3d');
    if (param === '1') localStorage.setItem('room310.room3d', '1');
    if (param === '0') localStorage.removeItem('room310.room3d');
    return localStorage.getItem('room310.room3d') === '1';
  } catch {
    return false;
  }
}

export const SHOW_ROOM_3D: boolean = typeof window !== 'undefined' && previewFlag();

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
