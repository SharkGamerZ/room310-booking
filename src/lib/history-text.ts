/**
 * The history log in plain words. One function turns one `events` row into a sentence
 * ("Matteo booked seat 7 on Mon 14 Dec, 12-19"); the admin History view and the CSV export both use it.
 * Pure: no DOM, no worker bindings. Old rows (before migration 0008) have plain-text details and no
 * actor, and read fine too.
 */
import { mediumDate } from './dates';
import { PERSON_COLOR_NAMES } from './people-colors';
import { isPluginKind, kindOf, matchKind } from './event-kinds';

/** One row of the history as the admin endpoint returns it. */
export interface HistoryEvent {
  /** Insert order, newest = highest. */
  seq: number;
  id: string;
  /** ISO time, UTC. */
  at: string;
  /** Person id, 'admin' or 'system'. */
  actor: string | null;
  /** Readable name of the actor: a person name, 'admin' or 'system'. */
  actorName: string;
  /** The subject (whose booking, away hours or colour), or null. */
  personId: string | null;
  personName: string | null;
  action: string;
  /** The namespaced kind of the action: `booking.create`, `look.save`, `plugin.<id>.<name>` (docs/event-log.md). */
  kind: string;
  seat: number | null;
  /** The booking or away date, YYYY-MM-DD. */
  date: string | null;
  startHour: number | null;
  endHour: number | null;
  guest: string | null;
  bookingId: string | null;
  device: string | null;
  /** Parsed JSON detail, a plain string (old rows), or null. */
  detail: unknown;
  /** The sentence (filled in by the server). */
  text: string;
}

export type HistoryEventInput = Omit<HistoryEvent, 'text' | 'seq' | 'id' | 'actorName' | 'kind'> &
  Partial<Pick<HistoryEvent, 'seq' | 'id' | 'actorName' | 'kind'>>;

/** Filter groups for the History view: action names that belong together. */
export const ACTION_GROUPS: ReadonlyArray<{
  key: string;
  label: string;
  actions: readonly string[];
  /** Action prefixes that belong to the group (plugin events). */
  prefixes?: readonly string[];
}> = [
  { key: 'bookings', label: 'Bookings', actions: ['book', 'move', 'cancel', 'admin_cancel'] },
  { key: 'away_hours', label: 'Away hours', actions: ['away', 'undo_away'] },
  {
    key: 'signins',
    label: 'Sign-ins and wrong codes',
    actions: ['join', 'link', 'logout', 'auth.code_failed', 'auth.admin_login', 'auth.admin_logout', 'auth.device_removed']
  },
  {
    key: 'people',
    label: 'People and devices',
    actions: [
      'color',
      'admin_rename',
      'admin_fixed_seat',
      'admin_color',
      'admin_merge',
      'admin_remove_person',
      'admin_unlink_device',
      'admin.device_trust'
    ]
  },
  { key: 'looks', label: 'Characters', actions: ['look_saved', 'look_reset', 'look_restored', 'look_seeded'] },
  { key: 'board', label: 'Whiteboard', actions: ['whiteboard_save', 'admin_whiteboard_restore'] },
  {
    key: 'closed',
    label: 'Closed days',
    actions: ['admin_closed_add', 'admin_closed_remove', 'admin_closed_restore']
  },
  {
    key: 'display',
    label: 'Office display',
    actions: ['admin_display_code_set', 'admin_display_off', 'display_login', 'display_logout']
  },
  { key: 'demo', label: 'Demo data', actions: ['admin_demo_seed', 'admin_demo_clear'] },
  { key: 'plugins', label: 'Plugins', actions: [], prefixes: ['plugin.'] }
];

const GROUP_BY_KEY = new Map(ACTION_GROUPS.map((group) => [group.key, group]));

/**
 * A filter value to the stored action names and prefixes behind it. Tokens (comma separated, any mix):
 * a group key (`bookings`), a flat action name (`book`), a namespaced kind (`booking.create`), a namespace
 * (`booking.*`) or a plugin namespace (`plugin.*`, `plugin.tea.*`).
 */
export function expandFilter(value: string): { names: string[]; prefixes: string[] } {
  const names = new Set<string>();
  const prefixes = new Set<string>();
  for (const part of value.split(',')) {
    const token = part.trim();
    if (token === '') continue;
    const group = GROUP_BY_KEY.get(token);
    if (group) {
      for (const action of group.actions) names.add(action);
      for (const prefix of group.prefixes ?? []) prefixes.add(prefix);
    } else {
      const match = matchKind(token);
      for (const name of match.names) names.add(name);
      for (const prefix of match.prefixes) prefixes.add(prefix);
    }
  }
  return { names: [...names], prefixes: [...prefixes] };
}

/** The exact action names behind a filter value (prefixes left out). */
export function expandActions(value: string): string[] {
  return expandFilter(value).names;
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

const hours = (start: number | null, end: number | null): string =>
  start !== null && end !== null ? `${start}-${end}` : '';

function day(date: string | null): string {
  return date ? mediumDate(date) : 'a day';
}

function when(date: string | null, start: number | null, end: number | null): string {
  const range = hours(start, end);
  return range ? `${day(date)}, ${range}` : day(date);
}

function colourName(slot: unknown): string {
  if (slot === null || slot === undefined) return 'automatic';
  const index = typeof slot === 'number' ? slot : Number.parseInt(String(slot), 10);
  const name = Number.isInteger(index) ? PERSON_COLOR_NAMES[index] : undefined;
  return name ? name.toLowerCase() : String(slot);
}

/** A string detail from before migration 0008, shown as a trailing note. */
function legacyNote(detail: unknown): string {
  return typeof detail === 'string' && detail !== '' ? ` (${detail})` : '';
}

/** The sentence for one event. */
export function describeEvent(event: HistoryEventInput): string {
  const who = event.personName ?? 'Someone';
  const detail = record(event.detail);
  const plain = event.detail;
  const guest = event.guest ? ` for guest ${event.guest}` : '';
  const seat = event.seat !== null ? `seat ${event.seat}` : 'a seat';
  const mode = detail.mode;

  switch (event.action) {
    case 'join':
      return `${who} joined as a new character`;
    case 'link':
      return `${who} signed in on another device`;
    case 'auth.device_removed': {
      const kind = str(detail.removedDevice);
      const count = num(detail.count) ?? 1;
      if (detail.all === true && count > 1) return `${who} signed out ${count} devices that were not theirs`;
      return `${who} said a new device was not theirs and signed it out${kind ? ` (${kind})` : ''}`;
    }
    case 'logout':
      return `${who} signed out of a device`;
    case 'book': {
      const note = mode === 'week' ? ' (whole week)' : legacyNote(plain);
      return `${who} booked ${seat}${guest} on ${when(event.date, event.startHour, event.endHour)}${note}`;
    }
    case 'move': {
      const before = record(detail.before);
      const from = num(before.seat);
      const wasStart = num(before.startHour);
      const wasEnd = num(before.endHour);
      if (from !== null && from === event.seat && wasStart !== null && wasEnd !== null) {
        // The admin edit can change the hours only: same seat, new hours.
        return `${who} changed the hours of ${seat}${guest} on ${when(event.date, event.startHour, event.endHour)} (was ${hours(wasStart, wasEnd)})`;
      }
      return `${who} moved ${from !== null ? `from seat ${from} ` : ''}to ${seat} on ${when(event.date, event.startHour, event.endHour)}`;
    }
    case 'cancel': {
      const after = record(detail.after);
      const cutTo = num(after.endHour);
      if (mode === 'cut' && cutTo !== null) {
        return `${who} shortened ${seat}${guest} on ${day(event.date)} to ${hours(event.startHour, cutTo)} (was ${hours(event.startHour, event.endHour)})`;
      }
      return `${who} cancelled ${seat}${guest} on ${when(event.date, event.startHour, event.endHour)}${legacyNote(plain)}`;
    }
    case 'away': {
      const note = mode === 'week' ? ' (whole week)' : '';
      return `${who} away ${when(event.date, event.startHour, event.endHour).replace(', ', ' ')}${note}`;
    }
    case 'undo_away':
      return `${who} cancelled away ${when(event.date, event.startHour, event.endHour).replace(', ', ' ')}`;
    case 'color': {
      const after = record(detail.after);
      const target = 'after' in detail ? after.color : plain;
      return `${who} changed colour to ${colourName(target)}`;
    }
    case 'look_saved': {
      const changed = Array.isArray(detail.changed) ? detail.changed.map(String) : [];
      const diff = Array.isArray(detail.diff) ? detail.diff.map(String) : [];
      const slug = str(detail.slug);
      // The short diff when the row has one (wear.head: cap > beanie), else the names of the changed fields.
      const part =
        diff.length > 0
          ? ` (${diff.slice(0, 3).join('; ')}${diff.length > 3 ? `; +${diff.length - 3} more` : ''})`
          : changed.length > 0
            ? ` (${changed.join(', ')})`
            : '';
      if (event.actor === 'admin' || event.personId === null) {
        return `admin saved the look of ${slug ?? 'a character'}${part}`;
      }
      return `${who} saved their character look${part}`;
    }
    case 'look_reset': {
      const slug = str(detail.slug);
      if (event.actor === 'admin' || event.personId === null) {
        return `admin reset the look of ${slug ?? 'a character'} to the default`;
      }
      return `${who} reset their character look to the default`;
    }
    case 'look_restored':
      return `admin restored an older look of ${str(detail.slug) ?? 'a character'}`;
    case 'look_seeded':
      return `${who} got a starting character look`;
    case 'whiteboard_save':
      return `${who} saved the whiteboard`;
    case 'admin_whiteboard_restore':
      return 'admin restored an older whiteboard drawing';
    case 'admin_rename': {
      const before = str(record(detail.before).name);
      const after = str(record(detail.after).name) ?? who;
      if (before) return `admin renamed ${before} to ${after}`;
      return `admin renamed ${who}${legacyNote(plain)}`;
    }
    case 'admin_fixed_seat': {
      const before = num(record(detail.before).fixedSeat);
      const after = event.seat;
      return `admin set the fixed seat of ${who} to ${after ?? 'none'} (was ${before ?? 'none'})`;
    }
    case 'admin_color': {
      const before = record(detail.before).color;
      const after = record(detail.after).color;
      return `admin set the colour of ${who} to ${colourName(after)} (was ${colourName(before)})`;
    }
    case 'admin_cancel': {
      const merged = detail.reason === 'merge';
      const note = merged ? ' while merging characters' : legacyNote(plain === 'cancelled by admin' ? '' : plain);
      return `admin cancelled ${seat} of ${who}${guest} on ${when(event.date, event.startHour, event.endHour)}${note}`;
    }
    case 'admin_merge': {
      const from = str(record(detail.from).name);
      const into = str(record(detail.into).name) ?? who;
      const moved = num(detail.movedBookings);
      const cancelled = num(detail.cancelledBookings);
      const counts =
        moved !== null && cancelled !== null
          ? ` (${moved} booking${moved === 1 ? '' : 's'} moved, ${cancelled} cancelled)`
          : '';
      if (from) return `admin merged ${from} into ${into}${counts}`;
      return `admin merged characters into ${who}${legacyNote(plain)}`;
    }
    case 'admin_remove_person':
      return `admin removed the character ${who === 'Someone' ? str(plain) ?? 'someone' : who}`;
    case 'admin.device_trust':
      return `admin confirmed a device of ${who}`;
    case 'admin_unlink_device':
      return `admin unlinked a device of ${who}`;
    case 'admin_closed_add': {
      const label = str(record(detail.after).label) ?? str(plain);
      return `admin closed the office on ${day(event.date)}${label ? ` (${label})` : ''}`;
    }
    case 'admin_closed_remove':
      return `admin opened the office on ${day(event.date)}`;
    case 'admin_closed_restore':
      return `admin restored the holiday on ${day(event.date)}`;
    case 'admin_demo_seed': {
      const bookings = num(detail.bookings);
      const away = num(detail.awayHours);
      const counts =
        bookings !== null && away !== null ? ` (${bookings} bookings, ${away} away hours)` : legacyNote(plain);
      return `admin added demo data${counts}`;
    }
    case 'admin_demo_clear': {
      const bookings = num(detail.bookings);
      const away = num(detail.awayHours);
      const counts =
        bookings !== null && away !== null ? ` (${bookings} bookings, ${away} away hours)` : legacyNote(plain);
      return `admin cleared demo data${counts}`;
    }
    case 'admin_display_code_set': {
      const out = num(detail.signedOutDisplays);
      return `admin set a new office display code${out ? ` (${out} display${out === 1 ? '' : 's'} signed out)` : ''}`;
    }
    case 'admin_display_off':
      return 'admin turned the office display off';
    case 'auth.code_failed': {
      const scope = str(detail.scope);
      const failures = num(detail.failures);
      const place = scope === 'admin' ? 'admin' : scope === 'display' ? 'display' : 'office';
      if (detail.everyone === true) {
        return `Many wrong ${place} codes from several places, new connections wait up to two minutes`;
      }
      if (detail.locked === true) {
        return `${failures ?? 'Many'} wrong ${place} codes in a row, that connection is locked for a few minutes`;
      }
      return `Wrong ${place} code${failures !== null && failures > 1 ? ` (${failures} in a row)` : ''}`;
    }
    case 'auth.admin_login':
      return 'admin signed in';
    case 'auth.admin_logout':
      return 'admin signed out';
    case 'display_login':
      return 'An office display signed in';
    case 'display_logout':
      return 'An office display signed out';
    default: {
      if (isPluginKind(event.action)) {
        const [, pluginId = 'plugin', ...rest] = event.action.split('.');
        const said = str(detail.text);
        const by = event.personName ?? (event.actor === 'admin' ? 'admin' : event.actor === 'system' ? 'the app' : null);
        return said ?? `${pluginId}${by ? ` (${by})` : ''}: ${rest.join('.')}`;
      }
      const actor = event.actor === 'admin' ? 'admin' : event.actor === 'system' ? 'the app' : who;
      const date = event.date ? ` on ${when(event.date, event.startHour, event.endHour)}` : '';
      return `${actor}: ${event.action}${date}${legacyNote(plain)}`;
    }
  }
}

/** The actor an old row (no `actor` column filled) most likely had. Used by the endpoint's SQL, mirrored here. */
export function guessActor(row: { action: string; personId: string | null }): string {
  if (row.action.startsWith('admin_')) return 'admin';
  if (row.personId === null && row.action.startsWith('look_')) return 'admin';
  return row.personId ?? 'system';
}

/** The namespaced kind of a row, for callers that only have the action. */
export { kindOf };
