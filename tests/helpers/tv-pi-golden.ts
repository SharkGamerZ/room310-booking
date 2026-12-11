import { visitsForDate } from '../../src/tv/easter-eggs';

/** Ordinary days, a leap day, both summer time changes, year ends, a Sunday: the seeds must not care. */
export const GOLDEN_DATES = [
  '2026-12-10',
  '2026-12-11',
  '2026-12-14',
  '2026-12-31',
  '2027-01-01',
  '2027-01-04',
  '2026-02-28',
  '2028-02-29',
  '2026-03-29',
  '2026-10-25',
  '2026-07-15',
  '2027-06-01',
  '2030-09-09',
  '2026-12-13'
];

export type GoldenRow = [string, number, string, number, number];

/** {date: [[id, startMinute, kind, seatPick, stay], ...]} */
export function goldenVisits(dates: readonly string[] = GOLDEN_DATES): Record<string, GoldenRow[]> {
  const out: Record<string, GoldenRow[]> = {};
  for (const date of dates) {
    out[date] = visitsForDate(date).map((v) => [v.id, v.startMinute, v.kind, v.seatPick, v.stay]);
  }
  return out;
}
