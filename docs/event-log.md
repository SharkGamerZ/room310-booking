# The event log

Everything that happens in Room 310 leaves one row in the D1 table `events`: who signed in, what each person did,
what the admin did, what a plugin wants to remember. The admin page (History tab) reads it; nothing else does.

The table is append only. A database trigger (`events_no_delete`, migration 0008) refuses every delete, and no code
edits a row. A person who is renamed, merged or removed leaves their old rows readable (the name is stored on the row).

## The shape of one event

| Field (API) | Column | Meaning |
| --- | --- | --- |
| `at` | `at` | When, ISO 8601 UTC. |
| `actor` | `actor` | Who did it: a person id, `admin` or `system`. |
| `personId`, `personName` | `person_id`, `person_name` | Who it is about (can differ from the actor: the admin cancels Sara's booking). `null` when nobody in particular. |
| `kind` | `action` | The namespaced kind, see below. |
| `device` | `device` | A coarse hint from the browser ("iPhone, Safari"). No address, no id. |
| `seat`, `date`, `startHour`, `endHour`, `guest`, `bookingId` | same | Filled by the booking-like kinds, `null` otherwise. |
| `detail` | `detail` | The payload: a small JSON object, at most 2048 characters (see Payload). |
| `text` | (computed) | The one-line sentence the admin page shows. |
| `quiet` | `quiet` | `1` for history-only rows that change nothing the room shows (sign-outs, display pairing, wrong codes). They do not move the live version counter, so they never make open pages reload. |

## Kinds

A kind is `namespace.name`, lower case. Every kind the app writes today:

| Kind | Stored as | When |
| --- | --- | --- |
| `booking.create` | `book` | A seat booked (one row per booked day for a whole week). |
| `booking.move` | `move` | A booking moved to another seat or hours. |
| `booking.cancel` | `cancel` | A booking cancelled or cut short. |
| `booking.admin_cancel` | `admin_cancel` | The admin cancelled someone's booking. |
| `release.create` | `away` | An owner frees their fixed seat for days or hours. |
| `release.undo` | `undo_away` | An owner takes freed hours back. |
| `auth.join` | `join` | A new character was made on a device. |
| `auth.link` | `link` | A device signed in as an existing character. |
| `auth.logout` | `logout` | A device signed out. |
| `auth.code_failed` | `auth.code_failed` | Wrong office, admin or display code, as counts (see Privacy). |
| `auth.admin_login` | `auth.admin_login` | The admin signed in. |
| `auth.admin_logout` | `auth.admin_logout` | The admin signed out. |
| `auth.device_removed` | `auth.device_removed` | A member answered "that wasn't me" to a new device notice; that device was signed out, or with `all` every unconfirmed one (`count`). |
| `admin.device_trust` | `admin.device_trust` | The admin confirmed a device of a member (it can then sign out the member's other devices). |
| `person.color` | `color` | A person changed their colour. |
| `look.save` | `look_saved` | A look was saved. Payload has `changed` (field names) and `diff` (short lines, see below). |
| `look.reset` | `look_reset` | A look went back to the default. |
| `look.restore` | `look_restored` | The admin restored an older look. |
| `look.seed` | `look_seeded` | A new character got a starting look. |
| `whiteboard.save` | `whiteboard_save` | The whiteboard was saved. |
| `whiteboard.restore` | `admin_whiteboard_restore` | The admin restored an older drawing. |
| `display.login`, `display.logout` | `display_login`, `display_logout` | An office display was paired or signed out. |
| `display.code_set`, `display.off` | `admin_display_code_set`, `admin_display_off` | The admin set a new display code or turned displays off. |
| `admin.person_rename`, `admin.fixed_seat`, `admin.person_color`, `admin.merge`, `admin.person_remove`, `admin.device_unlink` | `admin_rename`, `admin_fixed_seat`, `admin_color`, `admin_merge`, `admin_remove_person`, `admin_unlink_device` | Admin actions on people and devices. |
| `admin.closed_add`, `admin.closed_remove`, `admin.closed_restore` | `admin_closed_add`, `admin_closed_remove`, `admin_closed_restore` | Closed days. |
| `admin.demo_seed`, `admin.demo_clear` | `admin_demo_seed`, `admin_demo_clear` | Demo data. |
| `plugin.<id>.<name>` | same | Written by a plugin (below). |

Rows written before the kinds existed use the flat names in the second column. They are never rewritten:
`src/lib/event-kinds.ts` (`kindOf`) gives every stored name its kind, and the API returns both (`kind` and `action`).
New kinds are stored under their dotted name directly. To add a kind to the app: add it to `KIND_BY_ACTION` or
`NATIVE_KINDS` and `KIND_LABELS` in `src/lib/event-kinds.ts`, write the row, and add a sentence in
`src/lib/history-text.ts`. No migration is needed: `action` is free text.

Admin bookings (worker/admin-bookings.ts): when the admin books, edits, cancels or marks away for someone, the row uses the
same kind as the person's own action (`book`, `move`, `admin_cancel`, `away`, `undo_away`) with `actor = 'admin'`, the
affected person as `person_id`, and `by: 'admin'` in the payload. The History tab shows "by admin" for them.

## Writing an event

Inside the same D1 batch as the change (the app's own mutations), so a row exists exactly when the change happened:

```ts
await db.batch([
  db.prepare('INSERT INTO ...').bind(...),
  eventStatement(db, { personId, actor: personId, action: 'book', seat, date, detail: { ... } }, WHEN_PREVIOUS_CHANGED)
]);
```

Best effort, for events with no row of their own to stay in step with (`worker/events.ts`). These never throw and
never fail the request, whatever the database does:

```ts
await recordEvent(db, { personId: null, actor: 'system', action: 'auth.code_failed', quiet: true, detail: { ... } });
```

### For plugins

```ts
import { recordPluginEvent } from './events';

await recordPluginEvent(db, {
  pluginId: 'tea-rota',          // lower case words and dashes, up to 32 characters
  name: 'slot_taken',            // lower case with underscores, up to 40 characters
  personId: person.id,           // who it is about, or null
  actor: person.id,              // a person id, 'admin' or 'system'; default: the person, else 'system'
  payload: { slot: 3 },          // small JSON object
  text: 'Marco took the 10:30 tea slot' // optional one-liner for the History tab, up to 160 characters
});
```

The row is stored as `plugin.tea-rota.slot_taken`, quiet by default (`quiet: false` makes it move the live
version). A bad id or name returns `false` and writes nothing. The History tab shows `text`, or
`tea-rota (Marco): slot_taken` when there is none, and the filter "Plugins" finds every plugin row
(`action=plugin.*`, or `plugin.tea-rota.*` for one plugin).

A plugin should only write kinds under its own `plugin.<id>.` namespace. Plugins never read or change other rows.

## Payload

`detail` is JSON text. It is cut at 2048 characters: a bigger payload is replaced by `{"truncated":true,"chars":N}`
(a plain-string payload from an old call site is cut). Put identifiers and small values in it, never images, whole
looks or lists that grow. Do not put secrets, codes or addresses in it.

The look diff is the model: `look.save` stores `changed: ["wear"]` and `diff: ["wear.head: cap > beanie", "+wear.neck: scarf"]`
(at most 12 lines of 70 characters; `worker/look-diff.ts`), not the look.

## Privacy

- No code is ever stored: not the office code, not the admin code, not the display code. Wrong codes are counted.
- No address is stored in clear. The rate limit table keeps a SHA-256 of the address (an IPv6 address cut to /64);
  the log keeps only the first 8 hex characters of that hash (`src`), enough to tell two sources apart.
- `auth.code_failed` is written for the first wrong code of a streak and for the one that locks the source
  (10 for office and admin, 8 for display, within ten minutes). The tries in between are not logged, which keeps
  the log readable while somebody is guessing. When 20 wrong codes of one kind come in within two minutes from all sources together, one
  row with `everyone: true` is written (at most one every ten minutes per kind): networks that gave no right code in
  the last 30 days then wait until the last two minutes are quieter. Those known networks are kept as a keyed hash (`auth_trusted`), with
  no link to a person, for 30 days. The History tab also shows the live counts of the last ten minutes, per code.
- `device` is a coarse label ("Windows, Edge"), no version, no id.

## Reading it: the admin API

Both endpoints need an admin session (401 otherwise) and never cache.

- `GET /api/admin/history` returns `{ events, total, page, pageSize, pages, subjects, groups, kinds, codeFailures }`.
- `GET /api/admin/history.csv` returns the same filters as a file (up to 20000 rows; narrow the dates for more).

Filters, all optional, all combine: `person` (who it is about), `actor` (who did it: a person id, `admin`, `system`),
`action` or `kind` (comma separated: a group key such as `bookings` or `plugins`, a kind `booking.create`, a namespace
`booking.*`, `plugin.*`, `plugin.tea-rota.*`, or a stored name `book`), `from`/`to` (the day it was logged, Rome time,
`YYYY-MM-DD`), `dateFrom`/`dateTo` (the booking day), `page` (1-based) and `pageSize` (1 to 200, default 50; the
admin page asks for 100).

## Where the code is

- `src/lib/event-kinds.ts`: kinds, labels, filter matching, payload cap (shared, pure).
- `src/lib/history-text.ts`: the sentences and the filter groups.
- `worker/db.ts`: `eventStatement`, `logEvent`, `deviceHint`.
- `worker/events.ts`: best-effort writes, plugin API, wrong-code counts.
- `worker/look-diff.ts`: the short look diff.
- `worker/history.ts`: the admin endpoints and the CSV.
- `src/components/admin/HistorySection.svelte`: the History section of the admin page (a lazy chunk of its own, never part of the room page; opens on the last 7 days, 25 rows at a time).
- `migrations/0008_event_log.sql`: the columns, indexes and the no-delete trigger.
- Tests: `tests/event-log.test.ts`, `tests/event-log-full.test.ts`, `worker/look-diff.test.ts`.
