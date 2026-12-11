import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../worker/index';
import type { Bindings } from '../worker/env';
import {
  BUSIEST_COUNT,
  buildForecast,
  buildHistory,
  emptyHistory,
  forecastWindow,
  forgetOfficeHistory,
  historyWindow,
  loadGrid,
  loadHistory,
  type CellRow,
  type OfficeHistory
} from '../worker/office-stats';
import { DAY_END_HOUR, DAY_START_HOUR, HOURS_PER_DAY } from '../worker/rules';
import { createDb, type TestDb } from './helpers/d1';

// The migrations seed four fixed owners (seats 1, 4, 5, 10), created 2026-12-03.
// 2026-12-07 is a Monday.
const MON = '2026-12-07';
const TUE = '2026-12-08';
const WED = '2026-12-09';
const THU = '2026-12-10';
const FRI = '2026-12-11';
const SAT = '2026-12-12';
const OWNERS = 4;

let db: TestDb;

beforeEach(() => {
  db = createDb();
});

function person(id: string, name: string, extra: { fixed?: number | null; visitor?: number; created?: string } = {}): void {
  db.raw
    .prepare('INSERT INTO people (id, name, name_key, fixed_seat, created_at, visitor) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, name, name.toLowerCase(), extra.fixed ?? null, extra.created ?? '2026-12-03T00:00:00.000Z', extra.visitor ?? 0);
}

let counter = 0;
function book(
  personId: string,
  date: string,
  seat: number,
  startHour: number,
  endHour: number,
  extra: { guest?: string | null; demo?: number } = {}
): void {
  counter += 1;
  db.raw
    .prepare(
      `INSERT INTO bookings (id, person_id, date, seat, start_hour, end_hour, is_guest, guest_name, created_at, demo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      `b${counter}`,
      personId,
      date,
      seat,
      startHour,
      endHour,
      extra.guest === undefined ? 0 : 1,
      extra.guest ?? null,
      '2026-12-04T08:00:00.000Z',
      extra.demo ?? 0
    );
}

function release(personId: string, date: string, startHour: number, endHour: number, demo = 0): void {
  for (let hour = startHour; hour < endHour; hour += 1) {
    db.raw
      .prepare('INSERT INTO releases (person_id, date, hour, created_at, demo) VALUES (?, ?, ?, ?, ?)')
      .run(personId, date, hour, '2026-12-04T08:00:00.000Z', demo);
  }
}

const grid = (from: string, to: string, closed: string[] = []) => loadGrid(db, from, to, closed);
const cell = (cells: CellRow[], date: string, hour: number): CellRow => {
  const found = cells.find((row) => row.date === date && row.hour === hour);
  if (!found) throw new Error(`no cell ${date} ${hour}`);
  return found;
};

describe('office stats SQL: the grid', () => {
  it('has one row per office day and hour, with only the fixed owners in an empty week', async () => {
    const { cells } = await grid(MON, FRI);
    expect(cells).toHaveLength(5 * HOURS_PER_DAY);
    expect(cells.every((row) => row.seats === OWNERS && row.fixed === OWNERS && row.guests === 0)).toBe(true);
  });

  it('skips weekends and the closed dates it is given', async () => {
    const { cells } = await grid(FRI, addTwo(FRI), [MON]);
    // Fri 11, Sat 12, Sun 13: only Friday is an office day
    expect([...new Set(cells.map((row) => row.date))]).toEqual([FRI]);
    const closed = await grid(MON, WED, [TUE]);
    expect([...new Set(closed.cells.map((row) => row.date))]).toEqual([MON, WED]);
  });

  it('returns nothing for an empty or backwards window', async () => {
    const backwards = await grid(FRI, MON);
    expect(backwards.cells).toEqual([]);
    expect(backwards.seats).toEqual([]);
    expect(backwards.summary.away_hours).toBe(0);
  });

  it('adds a booking only for the hours it covers', async () => {
    person('marco', 'Marco');
    book('marco', TUE, 2, 9, 13);
    const { cells } = await grid(MON, FRI);
    expect(cell(cells, TUE, 8).seats).toBe(OWNERS);
    expect(cell(cells, TUE, 9).seats).toBe(OWNERS + 1);
    expect(cell(cells, TUE, 12).seats).toBe(OWNERS + 1);
    expect(cell(cells, TUE, 13).seats).toBe(OWNERS);
    expect(cell(cells, MON, 10).seats).toBe(OWNERS);
  });

  it('counts guests apart and still as a taken seat', async () => {
    person('marco', 'Marco');
    book('marco', WED, 2, 10, 12);
    book('marco', WED, 3, 10, 11, { guest: 'Anna' });
    const { cells, summary } = await grid(MON, FRI);
    expect(cell(cells, WED, 10)).toMatchObject({ seats: OWNERS + 2, guests: 1, fixed: OWNERS });
    expect(cell(cells, WED, 11)).toMatchObject({ seats: OWNERS + 1, guests: 0 });
    expect(summary.guest_bookings).toBe(1);
    expect(summary.guest_hours).toBe(1);
  });

  it('takes the owner out of the room for released hours', async () => {
    release('p-lorenzo', THU, 7, 19);
    release('p-francesco', THU, 13, 19);
    const { cells } = await grid(MON, FRI);
    expect(cell(cells, THU, 8).seats).toBe(OWNERS - 1);
    expect(cell(cells, THU, 13).seats).toBe(OWNERS - 2);
    expect(cell(cells, WED, 13).seats).toBe(OWNERS);
  });

  it('does not count a seat twice when a booking sits on a seat whose owner is away', async () => {
    person('marco', 'Marco');
    release('p-lorenzo', THU, 7, 19);
    book('marco', THU, 1, 9, 12);
    const { cells, summary } = await grid(MON, FRI);
    expect(cell(cells, THU, 8).seats).toBe(OWNERS - 1);
    // the booking fills Lorenzo's seat again: the room is back to four people
    expect(cell(cells, THU, 10).seats).toBe(OWNERS);
    expect(summary.away_hours).toBe(HOURS_PER_DAY);
    expect(summary.reused_hours).toBe(3);
  });

  it('does not count owners before the day they joined', async () => {
    person('newowner', 'Newowner', { fixed: 7, created: `${WED}T09:00:00.000Z` });
    const { cells } = await grid(MON, FRI);
    expect(cell(cells, TUE, 10).seats).toBe(OWNERS);
    expect(cell(cells, WED, 10).seats).toBe(OWNERS + 1);
  });
});

describe('office stats SQL: what is left out', () => {
  it('ignores demo bookings and demo releases', async () => {
    person('marco', 'Marco');
    book('marco', TUE, 2, 9, 13, { demo: 1 });
    release('p-lorenzo', TUE, 7, 19, 1);
    const { cells, summary } = await grid(MON, FRI);
    expect(cell(cells, TUE, 10).seats).toBe(OWNERS);
    expect(summary.away_hours).toBe(0);
  });

  it('ignores visitors and guests named like a visitor', async () => {
    person('v1', 'Pontarelli', { visitor: 1 });
    person('marco', 'Marco');
    book('v1', TUE, 2, 9, 13);
    book('marco', TUE, 3, 9, 13, { guest: ' De Sensi ' });
    book('marco', TUE, 6, 9, 13, { guest: 'Anna' });
    const { cells, summary } = await grid(MON, FRI);
    expect(cell(cells, TUE, 10)).toMatchObject({ seats: OWNERS + 1, guests: 1 });
    expect(summary.guest_bookings).toBe(1);
  });

  it('does not count bookings or releases on closed days or weekends', async () => {
    person('marco', 'Marco');
    book('marco', SAT, 2, 9, 13);
    book('marco', TUE, 2, 9, 13);
    release('p-lorenzo', TUE, 9, 11);
    release('p-lorenzo', SAT, 9, 11);
    const { summary } = await grid(MON, SAT, [TUE]);
    expect(summary.away_hours).toBe(0);
    expect(summary.guest_bookings).toBe(0);
  });
});

describe('office stats SQL: seats and totals', () => {
  it('sums the hours per seat, owner hours and guest hours', async () => {
    person('marco', 'Marco');
    book('marco', MON, 2, 7, 19);
    book('marco', MON, 3, 8, 10, { guest: 'Anna' });
    release('p-lorenzo', MON, 7, 9);
    const { seats, summary } = await grid(MON, TUE);
    const bySeat = new Map(seats.map((row) => [row.seat, row]));
    // two office days: Lorenzo's seat 1 lacks his two released hours
    expect(bySeat.get(1)).toMatchObject({ taken: 2 * HOURS_PER_DAY - 2, fixed_hours: 2 * HOURS_PER_DAY - 2 });
    expect(bySeat.get(2)).toMatchObject({ taken: HOURS_PER_DAY, fixed_hours: 0, guest_hours: 0 });
    expect(bySeat.get(3)).toMatchObject({ taken: 2, guest_hours: 2 });
    expect(bySeat.has(6)).toBe(false);
    expect(summary).toMatchObject({ away_hours: 2, reused_hours: 0, owner_hours: 2 * OWNERS * HOURS_PER_DAY, guest_bookings: 1, guest_hours: 2 });
  });

  it('uses the office hours of rules.ts, so a booking outside them cannot exist in the grid', async () => {
    const { cells } = await grid(MON, MON);
    expect(cells.map((row) => row.hour)).toEqual(Array.from({ length: HOURS_PER_DAY }, (_, index) => DAY_START_HOUR + index));
    expect(DAY_END_HOUR - DAY_START_HOUR).toBe(HOURS_PER_DAY);
  });
});

describe('office stats: history window and loading', () => {
  it('goes back eight Mondays but never before the first member, up to yesterday', () => {
    expect(historyWindow('2026-12-10', null)).toEqual({ from: '2026-10-19', to: '2026-12-09' });
    expect(historyWindow('2026-12-10', '2026-12-03')).toEqual({ from: '2026-12-03', to: '2026-12-09' });
    expect(historyWindow('2026-12-10', '2020-01-01').from).toBe('2026-10-19');
  });

  it('forecasts from tomorrow to the Sunday of next week', () => {
    expect(forecastWindow('2026-12-10')).toEqual({ from: '2026-12-11', to: '2026-12-20' });
  });

  it('loads a history with the closures it was given and counts the closed weekdays', async () => {
    person('marco', 'Marco');
    book('marco', WED, 2, 9, 13);
    const history = await loadHistory(db, THU, [
      { date: MON, label: 'Office closed', source: 'admin' },
      { date: TUE, label: 'Immaculate Conception', source: 'national' }
    ]);
    expect(history.from).toBe('2026-12-03');
    expect(history.to).toBe(WED);
    // 3, 4, 9 December: Mon and Tue were closed
    expect(history.days).toBe(3);
    expect(history.closedDays).toBe(2);
    expect(history.guests).toEqual({ bookings: 0, hours: 0 });
    expect(history.seats.find((entry) => entry.seat === 2)?.use).toBeCloseTo(4 / 36, 3);
    expect(history.seats.find((entry) => entry.seat === 1)).toMatchObject({ use: 1, fixed: true });
    expect(history.seats.find((entry) => entry.seat === 2)?.fixed).toBe(false);
  });

  it('is empty before the first finished day', async () => {
    const history = await loadHistory(db, '2026-12-03', []);
    expect(history.days).toBe(0);
    expect(history.use).toBeNull();
    expect(history.weekday.avg[0].every((value) => value === null)).toBe(true);
  });
});

const cellsFor = (date: string, seats: number[]): CellRow[] =>
  seats.map((count, index) => ({ date, hour: DAY_START_HOUR + index, seats: count, guests: 0, fixed: 0 }));
const flat = (date: string, count: number): CellRow[] => cellsFor(date, new Array<number>(HOURS_PER_DAY).fill(count));
const summary0 = { away_hours: 0, reused_hours: 0, owner_hours: 0, guest_bookings: 0, guest_hours: 0 };

function history(cells: CellRow[], extra: Partial<Parameters<typeof buildHistory>[0]> = {}): OfficeHistory {
  return buildHistory({
    from: '2026-12-01',
    to: '2026-12-31',
    closedDays: 0,
    grid: { cells, seats: [], summary: summary0 },
    fixedSeats: [],
    ...extra
  });
}

describe('buildHistory', () => {
  it('averages per weekday and hour and leaves weekdays without a sample null', () => {
    const result = history([...flat(MON, 4), ...flat('2026-12-14', 6), ...flat(WED, 10)]);
    expect(result.days).toBe(3);
    expect(result.weekday.samples).toEqual([2, 0, 1, 0, 0]);
    expect(result.weekday.avg[0][0]).toBe(5);
    expect(result.weekday.dayAvg).toEqual([5, null, 10, null, null]);
    expect(result.weekday.avg[1].every((value) => value === null)).toBe(true);
    // (4 + 6 + 10) / (3 days x 10 seats)
    expect(result.use).toBeCloseTo(20 / 30, 3);
  });

  it('lists the busiest days, fullest first, ties by peak then newest', () => {
    const rows = [
      ...flat('2026-12-01', 5),
      ...cellsFor('2026-12-02', [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 9]),
      ...flat('2026-12-03', 8),
      ...flat('2026-12-04', 2),
      ...flat('2026-12-07', 7),
      ...flat('2026-12-08', 6),
      ...flat('2026-12-09', 5)
    ];
    const result = history(rows);
    expect(result.busiest).toHaveLength(BUSIEST_COUNT);
    expect(result.busiest.map((day) => day.date)).toEqual(['2026-12-03', '2026-12-07', '2026-12-08', '2026-12-02', '2026-12-09']);
    expect(result.busiest[3]).toMatchObject({ avg: 5.3, peak: 9 });
  });

  it('groups days by calendar week, oldest first, with the share of seat-hours used', () => {
    const result = history([...flat(MON, 5), ...flat(TUE, 3), ...flat('2026-12-14', 10)]);
    expect(result.weeks).toEqual([
      { start: MON, days: 2, use: 0.4 },
      { start: '2026-12-14', days: 1, use: 1 }
    ]);
  });

  it('gives every seat an entry with its use of all office hours and marks the fixed ones', () => {
    const result = history(flat(MON, 1), {
      grid: {
        cells: flat(MON, 1),
        seats: [{ seat: 3, taken: 6, fixed_hours: 0, guest_hours: 0 }],
        summary: { away_hours: 12, reused_hours: 3, owner_hours: 48, guest_bookings: 2, guest_hours: 5 }
      },
      fixedSeats: [1]
    });
    expect(result.seats).toHaveLength(10);
    expect(result.seats[2]).toEqual({ seat: 3, use: 0.5, fixed: false });
    expect(result.seats[0]).toEqual({ seat: 1, use: 0, fixed: true });
    expect(result.away).toEqual({ hours: 12, reused: 3, ownerHours: 48 });
    expect(result.guests).toEqual({ bookings: 2, hours: 5 });
  });

  it('is all zeros and nulls with no data', () => {
    const result = emptyHistory('2026-12-03', '2026-12-02');
    expect(result.days).toBe(0);
    expect(result.use).toBeNull();
    expect(result.busiest).toEqual([]);
    expect(result.weeks).toEqual([]);
    expect(result.seats.every((seat) => seat.use === 0)).toBe(true);
  });
});

describe('buildForecast', () => {
  it('lists office weekdays with free seats per hour and marks closed days', () => {
    const cells = [...cellsFor(THU, [4, 4, 5, 6, 7, 8, 9, 10, 10, 4, 4, 4]), ...flat(FRI, 4)];
    const result = buildForecast(THU, '2026-12-14', cells, [{ date: FRI, label: 'Bridge' }]);
    expect(result.days.map((day) => day.date)).toEqual([THU, FRI, '2026-12-14']);
    expect(result.days[0].free).toEqual([6, 6, 5, 4, 3, 2, 1, 0, 0, 6, 6, 6]);
    expect(result.days[1]).toEqual({ date: FRI, closed: 'Bridge', free: [] });
    // no cell at all: nobody is in, everything is free
    expect(result.days[2].free).toEqual(new Array<number>(HOURS_PER_DAY).fill(10));
  });

  it('never reports negative free seats', () => {
    const result = buildForecast(THU, THU, flat(THU, 12), []);
    expect(result.days[0].free.every((value) => value === 0)).toBe(true);
  });
});

describe('GET /api/office-stats', () => {
  const NOW = new Date('2026-12-10T09:00:00Z');
  let env: Bindings;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    forgetOfficeHistory();
    env = {
      DB: db,
      ASSETS: { fetch: async () => new Response('asset') },
      OFFICE_CODE: 'office-test',
      ADMIN_CODE: 'admin-test'
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    forgetOfficeHistory();
  });

  it('needs a sign-in', async () => {
    const response = await app.request('/api/office-stats', {}, env);
    expect(response.status).toBe(401);
  });

  it('returns the history and the forecast, short-cached and private', async () => {
    const joined = await app.request(
      '/api/join',
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: 'office-test', name: 'Marco', confirm: true }) },
      env
    );
    const cookie = (joined.headers.getSetCookie().find((line) => line.startsWith('room310_session=')) ?? '').split(';')[0];
    const response = await app.request('/api/office-stats', { headers: { cookie } }, env);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, max-age=60');
    const body = (await response.json()) as { today: string; history: OfficeHistory; forecast: { days: Array<{ date: string }> } };
    expect(body.today).toBe('2026-12-10');
    // 3 and 4 December, 9 December (7 closed by the migration, 8 a public holiday)
    expect(body.history.days).toBe(3);
    expect(body.history.closedDays).toBe(2);
    expect(body.forecast.days[0].date).toBe(FRI);
    expect(body.forecast.days).toHaveLength(6);
  });
});

function addTwo(date: string): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  parsed.setUTCDate(parsed.getUTCDate() + 2);
  return parsed.toISOString().slice(0, 10);
}
