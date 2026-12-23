/**
 * Event kinds of the history log: one stable, namespaced name per thing that can be logged.
 *
 * The `events` table stores the name in its `action` column. Rows written before this file existed use
 * flat names ('book', 'look_saved', 'admin_merge'); they are never rewritten (the table is append only).
 * `kindOf` gives every row its namespaced kind, so the admin view, the CSV and plugins all talk in the same
 * vocabulary: `booking.create`, `look.save`, `auth.code_failed`, `plugin.<id>.<name>`.
 *
 * Pure: no DOM, no worker bindings. Shared by the worker and the admin page. Documented in docs/event-log.md.
 */

/** A payload (the `detail` column) is cut to this many UTF-16 characters of JSON. */
export const EVENT_PAYLOAD_MAX_CHARS = 2048;

/** Flat action name (as stored by older rows and by the app's own writes) to namespaced kind. */
export const KIND_BY_ACTION: Readonly<Record<string, string>> = {
  book: 'booking.create',
  move: 'booking.move',
  cancel: 'booking.cancel',
  admin_cancel: 'booking.admin_cancel',
  away: 'release.create',
  undo_away: 'release.undo',
  join: 'auth.join',
  link: 'auth.link',
  logout: 'auth.logout',
  color: 'person.color',
  look_saved: 'look.save',
  look_reset: 'look.reset',
  look_restored: 'look.restore',
  look_seeded: 'look.seed',
  whiteboard_save: 'whiteboard.save',
  admin_whiteboard_restore: 'whiteboard.restore',
  display_login: 'display.login',
  display_logout: 'display.logout',
  admin_display_code_set: 'display.code_set',
  admin_display_off: 'display.off',
  admin_rename: 'admin.person_rename',
  admin_fixed_seat: 'admin.fixed_seat',
  admin_color: 'admin.person_color',
  admin_merge: 'admin.merge',
  admin_remove_person: 'admin.person_remove',
  admin_unlink_device: 'admin.device_unlink',
  admin_closed_add: 'admin.closed_add',
  admin_closed_remove: 'admin.closed_remove',
  admin_closed_restore: 'admin.closed_restore',
  admin_demo_seed: 'admin.demo_seed',
  admin_demo_clear: 'admin.demo_clear'
};

/** Kinds the app writes under their dotted name (nothing older to map). */
export const NATIVE_KINDS = ['auth.code_failed', 'auth.admin_login', 'auth.admin_logout', 'auth.device_removed', 'admin.device_trust'] as const;

const ACTION_BY_KIND = new Map<string, string>([
  ...Object.entries(KIND_BY_ACTION).map(([action, kind]) => [kind, action] as [string, string]),
  ...NATIVE_KINDS.map((kind) => [kind, kind] as [string, string])
]);

/** Short names for the kind picker of the admin page. */
export const KIND_LABELS: Readonly<Record<string, string>> = {
  'booking.create': 'Booked a seat',
  'booking.move': 'Moved a booking',
  'booking.cancel': 'Cancelled a booking',
  'booking.admin_cancel': 'Admin cancelled a booking',
  'release.create': 'Freed days (away)',
  'release.undo': 'Took freed days back',
  'auth.join': 'New character joined',
  'auth.link': 'Device signed in',
  'auth.logout': 'Device signed out',
  'auth.code_failed': 'Wrong code',
  'auth.admin_login': 'Admin signed in',
  'auth.admin_logout': 'Admin signed out',
  'auth.device_removed': 'Signed out an unknown device',
  'person.color': 'Changed colour',
  'look.save': 'Saved a look',
  'look.reset': 'Reset a look',
  'look.restore': 'Restored a look',
  'look.seed': 'Starting look',
  'whiteboard.save': 'Saved the whiteboard',
  'whiteboard.restore': 'Restored the whiteboard',
  'display.login': 'Display paired',
  'display.logout': 'Display signed out',
  'display.code_set': 'New display code',
  'display.off': 'Display turned off',
  'admin.person_rename': 'Renamed a person',
  'admin.fixed_seat': 'Changed a fixed seat',
  'admin.person_color': 'Set a colour',
  'admin.merge': 'Merged characters',
  'admin.person_remove': 'Removed a character',
  'admin.device_unlink': 'Unlinked a device',
  'admin.device_trust': 'Confirmed a device',
  'admin.closed_add': 'Closed a day',
  'admin.closed_remove': 'Opened a day',
  'admin.closed_restore': 'Restored a holiday',
  'admin.demo_seed': 'Added demo data',
  'admin.demo_clear': 'Cleared demo data'
};

/** `plugin.<id>.<name>`: the plugin id is lower-case words with dashes, the event name lower-case with underscores. */
const PLUGIN_ID = /^[a-z][a-z0-9-]{0,31}$/;
const PLUGIN_NAME = /^[a-z][a-z0-9_]{0,39}$/;

/** The stored name of a plugin event, or null when the id or the name is not allowed. */
export function pluginKind(pluginId: string, name: string): string | null {
  return PLUGIN_ID.test(pluginId) && PLUGIN_NAME.test(name) ? `plugin.${pluginId}.${name}` : null;
}

export function isPluginKind(kind: string): boolean {
  return kind.startsWith('plugin.');
}

/** The namespaced kind of a stored action name. Unknown flat names are returned as they are. */
export function kindOf(action: string): string {
  return KIND_BY_ACTION[action] ?? action;
}

/** The namespace of a kind: `booking`, `look`, `plugin.<id>`. */
export function namespaceOf(kind: string): string {
  if (isPluginKind(kind)) return kind.split('.').slice(0, 2).join('.');
  const dot = kind.indexOf('.');
  return dot === -1 ? kind : kind.slice(0, dot);
}

/** What a kind filter token stands for in the `action` column. */
export interface KindMatch {
  /** Exact action names. */
  names: string[];
  /** Action prefixes (a `plugin.x.*` filter). */
  prefixes: string[];
}

/**
 * A kind filter token to the stored names behind it: an exact kind (`booking.create`), a namespace
 * (`booking.*`, `plugin.*`, `plugin.tea.*`) or a flat stored name (`book`).
 */
export function matchKind(token: string): KindMatch {
  const value = token.trim();
  if (value === '') return { names: [], prefixes: [] };
  if (value.endsWith('.*')) {
    const ns = value.slice(0, -1); // keeps the trailing dot
    if (isPluginKind(ns)) return { names: [], prefixes: [ns] };
    const names = [...ACTION_BY_KIND.entries()]
      .filter(([kind]) => kind.startsWith(ns))
      .map(([, action]) => action);
    return { names, prefixes: [] };
  }
  const action = ACTION_BY_KIND.get(value);
  return { names: [action ?? value], prefixes: [] };
}

/**
 * Shortens a payload for the log: JSON text up to EVENT_PAYLOAD_MAX_CHARS, else a small marker that says how
 * big it was. Strings pass through (old call sites) with the same cap.
 */
export function capPayload(detail: string | Record<string, unknown> | null | undefined): string | null {
  if (detail === undefined || detail === null) return null;
  const text = typeof detail === 'string' ? detail : JSON.stringify(detail);
  if (text.length <= EVENT_PAYLOAD_MAX_CHARS) return text;
  if (typeof detail === 'string') return text.slice(0, EVENT_PAYLOAD_MAX_CHARS);
  return JSON.stringify({ truncated: true, chars: text.length });
}
