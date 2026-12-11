/** Desktop keyboard shortcuts, as a pure key-to-command map. */
export type Command =
  | { type: 'hour'; delta: number }
  | { type: 'day'; delta: number }
  | { type: 'week'; delta: number }
  | { type: 'seat'; seat: number }
  | { type: 'book' }
  | { type: 'usual' }
  | { type: 'now' }
  | { type: 'find' }
  | { type: 'share' }
  | { type: 'help' };

export interface KeyInfo {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}

export function commandFor(event: KeyInfo): Command | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  const key = event.key;
  switch (key) {
    case 'ArrowLeft':
      return { type: 'hour', delta: -1 };
    case 'ArrowRight':
      return { type: 'hour', delta: 1 };
    case 'ArrowUp':
    case '[':
      return { type: 'day', delta: -1 };
    case 'ArrowDown':
    case ']':
      return { type: 'day', delta: 1 };
    case ',':
      return { type: 'week', delta: -1 };
    case '.':
      return { type: 'week', delta: 1 };
    case '?':
      return { type: 'help' };
    case '/':
      return { type: 'find' };
  }
  if (/^[1-9]$/.test(key)) return { type: 'seat', seat: Number(key) };
  if (key === '0') return { type: 'seat', seat: 10 };
  switch (key.toLowerCase()) {
    case 'b':
      return { type: 'book' };
    case 'u':
      return { type: 'usual' };
    case 't':
    case 'n':
      return { type: 'now' };
    case 's':
      return { type: 'share' };
    case 'h':
      return { type: 'help' };
  }
  return null;
}

/** True when the key press belongs to a text field or a control that uses the keys itself. */
export function typingTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element || typeof element.closest !== 'function') return false;
  if (element.isContentEditable) return true;
  return element.closest('input, textarea, select, [role="slider"], [role="menu"]') !== null;
}

export const SHORTCUT_HELP: Array<{ keys: string[]; text: string }> = [
  { keys: ['←', '→'], text: 'Earlier or later hour' },
  { keys: ['↑', '↓'], text: 'Previous or next day (also [ and ])' },
  { keys: [',', '.'], text: 'Previous or next week' },
  { keys: ['1', '…', '0'], text: 'Open seat 1 to 9, and 0 for seat 10' },
  { keys: ['B'], text: 'Book (or cancel) the hours picked on the open seat' },
  { keys: ['U'], text: 'Book your usual seat and hours' },
  { keys: ['T'], text: 'Jump to now' },
  { keys: ['/'], text: 'Find a person' },
  { keys: ['S'], text: 'Copy link to this view' },
  { keys: ['?'], text: 'Show or hide this help' },
  { keys: ['Esc'], text: 'Close seat, menu or help' }
];
