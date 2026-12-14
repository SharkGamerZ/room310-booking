/**
 * The booking history for the admin page: a read-only view of the append-only `events` table
 * (migration 0008 added who did it, the name of the subject, the booking id and a device hint).
 *
 *   GET /api/admin/history      newest first, filters, paging; JSON with a sentence per row
 *   GET /api/admin/history.csv  the same filters, every matching row (capped), as a CSV file
 *
 * Both are admin only. Nothing here writes. Filters (all optional, all combine):
 *   person    subject person id          actor     person id, 'admin' or 'system'
 *   action    names, kinds or groups, comma separated (`book,cancel`, `booking.create`, `booking.*`, `bookings`,
 *             `plugin.*`; see ACTION_GROUPS and src/lib/event-kinds.ts). `kind` is an alias.
 *   from, to  the day the event was logged (Europe/Rome), YYYY-MM-DD, both ends included
 *   dateFrom, dateTo  the booking or away date the event is about, YYYY-MM-DD, both ends included
 *   page, pageSize    1-based page, 1..200 rows (default 50)
 */
import type { Context, Hono } from 'hono';
import type { Bindings } from './env';
import { describeEvent, expandFilter, ACTION_GROUPS, type HistoryEvent } from '../src/lib/history-text';
import { kindOf, KIND_LABELS } from '../src/lib/event-kinds';
import { currentFailureCounts } from './events';
import { addDays, hourInRome, parseDate, todayInRome } from './rules';

type AppContext = Context<{ Bindings: Bindings }>;

export const HISTORY_PAGE_SIZE = 50;
export const HISTORY_MAX_PAGE_SIZE = 200;
/** The CSV stops here; a longer log is exported with a date range. */
export const HISTORY_CSV_MAX_ROWS = 20000;

export interface HistoryDeps {
  isAdmin: (c: AppContext) => Promise<boolean>;
}

/**
 * The actor of a row, also for rows from before migration 0008 (their `actor` is NULL): admin
 * actions and admin look saves are the admin's, everything else belongs to the person it is about.
 */
const ACTOR_SQL = `COALESCE(e.actor,
  CASE
    WHEN e.action LIKE 'admin\\_%' ESCAPE '\\' THEN 'admin'
    WHEN e.person_id IS NULL AND e.action LIKE 'look\\_%' ESCAPE '\\' THEN 'admin'
    ELSE COALESCE(e.person_id, 'system')
  END)`;

interface Filters {
  where: string;
  params: unknown[];
}

type FilterResult = { ok: true; filters: Filters } | { ok: false; message: string };

/** First instant (ISO, UTC) of a calendar day in Europe/Rome. */
export function romeDayStart(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  for (const offsetHours of [1, 2]) {
    const candidate = new Date(Date.UTC(year, month - 1, day) - offsetHours * 3_600_000);
    if (todayInRome(candidate) === date && hourInRome(candidate) === 0) {
      return candidate.toISOString();
    }
  }
  return new Date(Date.UTC(year, month - 1, day)).toISOString();
}

function dateParam(c: AppContext, name: string): string | null | undefined {
  const raw = c.req.query(name);
  if (raw === undefined || raw === '') return undefined;
  return parseDate(raw) ? raw : null;
}

function buildFilters(c: AppContext): FilterResult {
  const clauses: string[] = [];
  const params: unknown[] = [];

  const person = c.req.query('person');
  if (person) {
    clauses.push('e.person_id = ?');
    params.push(person);
  }
  const actor = c.req.query('actor');
  if (actor) {
    clauses.push(`${ACTOR_SQL} = ?`);
    params.push(actor);
  }
  const action = c.req.query('action') ?? c.req.query('kind');
  if (action) {
    const match = expandFilter(action);
    const names = match.names.slice(0, 60);
    const prefixes = match.prefixes.slice(0, 10);
    const parts: string[] = [];
    if (names.length > 0) {
      parts.push(`e.action IN (${names.map(() => '?').join(', ')})`);
      params.push(...names);
    }
    for (const prefix of prefixes) {
      // A range, not LIKE, so the (action, at) index is used; '/' is the character after '.'.
      parts.push('(e.action >= ? AND e.action < ?)');
      params.push(prefix, `${prefix.slice(0, -1)}/`);
    }
    if (parts.length > 0) clauses.push(`(${parts.join(' OR ')})`);
  }

  const from = dateParam(c, 'from');
  const to = dateParam(c, 'to');
  const dateFrom = dateParam(c, 'dateFrom');
  const dateTo = dateParam(c, 'dateTo');
  if (from === null || to === null || dateFrom === null || dateTo === null) {
    return { ok: false, message: 'Dates are YYYY-MM-DD.' };
  }
  if (from) {
    clauses.push('e.at >= ?');
    params.push(romeDayStart(from));
  }
  if (to) {
    clauses.push('e.at < ?');
    params.push(romeDayStart(addDays(to, 1)));
  }
  if (dateFrom) {
    clauses.push('e.date >= ?');
    params.push(dateFrom);
  }
  if (dateTo) {
    clauses.push('e.date <= ?');
    params.push(dateTo);
  }

  return {
    ok: true,
    filters: { where: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '', params }
  };
}

interface EventRow {
  seq: number;
  id: string;
  at: string;
  person_id: string | null;
  action: string;
  seat: number | null;
  date: string | null;
  start_hour: number | null;
  end_hour: number | null;
  guest: string | null;
  detail: string | null;
  booking_id: string | null;
  device: string | null;
  actor_id: string;
  person_name: string | null;
  actor_name: string | null;
}

const SELECT_EVENTS = `
  SELECT e.rowid AS seq, e.id, e.at, e.person_id, e.action, e.seat, e.date, e.start_hour, e.end_hour,
         e.guest, e.detail, e.booking_id, e.device,
         ${ACTOR_SQL} AS actor_id,
         COALESCE(e.person_name, p.name) AS person_name,
         a.name AS actor_name
  FROM events e
  LEFT JOIN people p ON p.id = e.person_id
  LEFT JOIN people a ON a.id = e.actor`;

function parseDetail(text: string | null): unknown {
  if (text === null) return null;
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.parse(trimmed) as unknown;
    } catch {
      return text;
    }
  }
  return text;
}

function toEvent(row: EventRow): HistoryEvent {
  const actorName =
    row.actor_id === 'admin' || row.actor_id === 'system'
      ? row.actor_id
      : row.actor_id === row.person_id
        ? row.person_name ?? row.actor_id
        : row.actor_name ?? row.actor_id;
  const base = {
    seq: Number(row.seq),
    id: row.id,
    at: row.at,
    actor: row.actor_id,
    actorName,
    personId: row.person_id,
    personName: row.person_name,
    action: row.action,
    kind: kindOf(row.action),
    seat: row.seat,
    date: row.date,
    startHour: row.start_hour,
    endHour: row.end_hour,
    guest: row.guest,
    bookingId: row.booking_id,
    device: row.device,
    detail: parseDetail(row.detail)
  };
  return { ...base, text: describeEvent(base) };
}

function intParam(c: AppContext, name: string, fallback: number, min: number, max: number): number {
  const value = Number.parseInt(c.req.query(name) ?? '', 10);
  if (!Number.isInteger(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

/** One CSV cell. Cells that start like a formula get a leading quote, so a spreadsheet shows them as text. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const CSV_HEADER = [
  'logged_at_utc',
  'logged_at_rome',
  'actor',
  'person',
  'kind',
  'action',
  'date',
  'seat',
  'start_hour',
  'end_hour',
  'guest',
  'device',
  'summary',
  'detail'
];

function romeStamp(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Rome',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(new Date(iso));
  const get = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

export function eventsToCsv(events: HistoryEvent[]): string {
  const lines = [CSV_HEADER.join(',')];
  for (const event of events) {
    const detail =
      event.detail === null ? '' : typeof event.detail === 'string' ? event.detail : JSON.stringify(event.detail);
    lines.push(
      [
        event.at,
        romeStamp(event.at),
        event.actorName,
        event.personName ?? '',
        event.kind,
        event.action,
        event.date ?? '',
        event.seat ?? '',
        event.startHour ?? '',
        event.endHour ?? '',
        event.guest ?? '',
        event.device ?? '',
        event.text,
        detail
      ]
        .map(csvCell)
        .join(',')
    );
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function registerHistoryRoutes(app: Hono<{ Bindings: Bindings }>, deps: HistoryDeps): void {
  const adminRequired = (c: AppContext) =>
    c.json({ error: 'admin_required', message: 'Enter the admin code.' }, 401);

  app.get('/api/admin/history', async (c) => {
    if (!(await deps.isAdmin(c))) return adminRequired(c);
    const built = buildFilters(c);
    if (!built.ok) return c.json({ error: 'invalid-date', message: built.message }, 400);
    const { where, params } = built.filters;
    const db = c.env.DB;

    const pageSize = intParam(c, 'pageSize', HISTORY_PAGE_SIZE, 1, HISTORY_MAX_PAGE_SIZE);
    const requested = intParam(c, 'page', 1, 1, 100000);

    const totalRow = await db
      .prepare(`SELECT COUNT(*) AS n FROM events e ${where}`)
      .bind(...params)
      .first<{ n: number }>();
    const total = Number(totalRow?.n ?? 0);
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(requested, pages);

    const rows = await db
      .prepare(`${SELECT_EVENTS} ${where} ORDER BY e.at DESC, e.rowid DESC LIMIT ? OFFSET ?`)
      .bind(...params, pageSize, (page - 1) * pageSize)
      .all<EventRow>();

    // People the filter can offer: everybody the log knows, also removed or merged characters.
    const subjects = await db
      .prepare(
        `SELECT e.person_id AS id, COALESCE(p.name, MAX(e.person_name)) AS name
         FROM events e LEFT JOIN people p ON p.id = e.person_id
         WHERE e.person_id IS NOT NULL
         GROUP BY e.person_id
         ORDER BY LOWER(COALESCE(p.name, MAX(e.person_name), e.person_id))`
      )
      .all<{ id: string; name: string | null }>();

    // The kinds the log holds (the picker offers those), also plugin kinds nobody has listed anywhere.
    const kindsInLog = await db
      .prepare('SELECT action, COUNT(*) AS n FROM events GROUP BY action')
      .all<{ action: string; n: number }>();

    c.header('Cache-Control', 'no-store');
    return c.json({
      events: rows.results.map(toEvent),
      total,
      page,
      pageSize,
      pages,
      subjects: subjects.results.map((row) => ({ id: row.id, name: row.name ?? row.id })),
      groups: ACTION_GROUPS.map((group) => ({ key: group.key, label: group.label })),
      kinds: kindsInLog.results
        .map((row) => ({ kind: kindOf(row.action), label: KIND_LABELS[kindOf(row.action)] ?? kindOf(row.action), n: Number(row.n) }))
        .sort((a, b) => a.kind.localeCompare(b.kind)),
      codeFailures: await currentFailureCounts(db)
    });
  });

  app.get('/api/admin/history.csv', async (c) => {
    if (!(await deps.isAdmin(c))) return adminRequired(c);
    const built = buildFilters(c);
    if (!built.ok) return c.json({ error: 'invalid-date', message: built.message }, 400);
    const { where, params } = built.filters;
    const rows = await c.env.DB
      .prepare(`${SELECT_EVENTS} ${where} ORDER BY e.at DESC, e.rowid DESC LIMIT ?`)
      .bind(...params, HISTORY_CSV_MAX_ROWS)
      .all<EventRow>();
    const stamp = todayInRome();
    return new Response(eventsToCsv(rows.results.map(toEvent)), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="room310-history-${stamp}.csv"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      }
    });
  });
}
