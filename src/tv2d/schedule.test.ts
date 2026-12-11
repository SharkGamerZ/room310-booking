import { describe, expect, it } from 'vitest';
import {
  NIGHT_POLL_SECONDS,
  POLL_SECONDS,
  closedScreen,
  phaseAt,
  pollSeconds,
  rosterFor,
  secondsToPhaseChange,
  type PiPayload,
  type Stretch
} from './schedule';

const ROSTER: Stretch[] = [
  { seat: 1, name: 'Lorenzo', sprite: 'lorenzo', from: 8, to: 20 },
  { seat: 2, name: 'Andrea', sprite: 'andrea', from: 9, to: 12 },
  { seat: 2, name: 'Elia', sprite: 'elia', from: 12, to: 14 },
  { seat: 6, name: 'Matteo', sprite: 'guest', from: 8, to: 13 }
];
const NEXT_ROSTER: Stretch[] = [{ seat: 4, name: 'Marco', sprite: 'marco', from: 9, to: 17 }];

const PAYLOAD: PiPayload = {
  v: 1,
  version: 7,
  serverTime: '2026-12-10T10:00:00Z',
  date: '2026-12-10',
  seconds: 11 * 3600,
  phase: 'open',
  open: [8, 20],
  next: '2026-12-11',
  closed: null,
  roster: ROSTER,
  nextRoster: NEXT_ROSTER
};

describe('the phase of the day', () => {
  it('follows the office hours of an open day', () => {
    expect(phaseAt(PAYLOAD, '2026-12-10', 6)).toBe('before');
    expect(phaseAt(PAYLOAD, '2026-12-10', 8)).toBe('open');
    expect(phaseAt(PAYLOAD, '2026-12-10', 19)).toBe('open');
    expect(phaseAt(PAYLOAD, '2026-12-10', 20)).toBe('after');
  });

  it('closed days and unknown days are closed', () => {
    const closed = { ...PAYLOAD, phase: 'closed' as const, next: '2026-12-14' };
    expect(phaseAt(closed, '2026-12-10', 12)).toBe('closed');
    expect(phaseAt(closed, '2026-12-14', 12)).toBe('open'); // the next open day
    expect(phaseAt(PAYLOAD, '2026-12-12', 12)).toBe('closed'); // weekend, unknown
    expect(phaseAt(null, '2026-12-10', 12)).toBe('closed');
  });

  it('the roster is only for its own day', () => {
    expect(rosterFor(PAYLOAD, '2026-12-10')).toEqual(ROSTER);
    expect(rosterFor(PAYLOAD, '2026-12-11')).toEqual(NEXT_ROSTER);
    expect(rosterFor(PAYLOAD, '2026-12-12')).toBeNull();
    expect(rosterFor(null, '2026-12-10')).toBeNull();
  });

  it('polls every 15 s by day and every 15 min at night', () => {
    expect(pollSeconds('open')).toBe(POLL_SECONDS);
    for (const phase of ['before', 'after', 'closed'] as const) expect(pollSeconds(phase)).toBe(NIGHT_POLL_SECONDS);
  });

  it('knows the seconds to the next opening or closing', () => {
    expect(secondsToPhaseChange(PAYLOAD, 7 * 3600)).toBe(3600);
    expect(secondsToPhaseChange(PAYLOAD, 19 * 3600 + 1800)).toBe(1800);
    expect(secondsToPhaseChange(PAYLOAD, 21 * 3600)).toBeNull();
  });
});

describe('the screens outside office hours', () => {
  const WEEKDAY: PiPayload = {
    ...PAYLOAD,
    open: [7, 19],
    date: '2026-12-10',
    next: '2026-12-11',
    nextRoster: NEXT_ROSTER
  };
  const screen = (payload: PiPayload, date: string, hour: number, minute = 0) =>
    closedScreen(payload, date, hour * 3600 + minute * 60);

  it('evening lists tomorrow', () => {
    const info = screen(WEEKDAY, '2026-12-10', 22);
    expect(info.kind).toBe('after');
    expect(info.title).toBe('FRIDAY 11');
    expect(info.roster).toEqual(NEXT_ROSTER);
    expect(info.ribbon).toBe('CLOSED FOR TODAY');
    expect(info.night).toBe(true);
    expect(info.target).toBe('2026-12-11');
  });

  it('before opening lists today', () => {
    const payload = { ...WEEKDAY, next: '2026-12-10', nextRoster: [] };
    const info = screen(payload, '2026-12-10', 5, 30);
    expect(info.kind).toBe('before');
    expect(info.title).toBe('THURSDAY 10');
    expect(info.roster).toEqual(ROSTER);
    expect(info.ribbon).toBe('OPENS AT 07:00');
    expect(info.night).toBe(true);
  });

  it('after midnight the stored next day becomes today', () => {
    const info = screen(WEEKDAY, '2026-12-11', 0, 5);
    expect(info.kind).toBe('before');
    expect(info.roster).toEqual(NEXT_ROSTER);
  });

  it('Saturday by day is lit and lists Monday', () => {
    const payload: PiPayload = {
      ...WEEKDAY,
      date: '2026-12-12',
      phase: 'closed',
      next: '2026-12-14',
      roster: [],
      nextRoster: NEXT_ROSTER
    };
    const info = screen(payload, '2026-12-12', 11, 20);
    expect(info.kind).toBe('weekend');
    expect(info.title).toBe('MONDAY 14');
    expect(info.roster).toEqual(NEXT_ROSTER);
    expect(info.ribbon).toBe('WEEKEND');
    expect(info.night).toBe(false);
  });

  it('a closed day shows its reason', () => {
    const payload: PiPayload = {
      ...WEEKDAY,
      date: '2026-12-08',
      phase: 'closed',
      closed: 'Immacolata Concezione',
      next: '2026-12-09',
      roster: [],
      nextRoster: NEXT_ROSTER
    };
    const info = screen(payload, '2026-12-08', 11);
    expect(info.kind).toBe('closed');
    expect(info.ribbon).toBe('IMMACOLATA CONCEZIONE');
    expect(info.title).toBe('WEDNESDAY 9');
  });

  it('an unknown next day still gives a screen', () => {
    const info = screen({ ...WEEKDAY, next: null, nextRoster: [] }, '2026-12-10', 22);
    expect(info.roster).toEqual([]);
    expect(info.title).toBe('NEXT WORKING DAY');
  });

  it('an old server without nextRoster shows an empty table', () => {
    const { nextRoster, ...old } = WEEKDAY;
    void nextRoster;
    const info = screen(old as PiPayload, '2026-12-10', 22);
    expect(info.roster).toEqual([]);
    expect(info.known).toBe(false);
    expect(info.title).toBe('FRIDAY 11');
  });
});
