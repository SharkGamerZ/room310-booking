/**
 * The view lives in the address: ?d=2026-12-10&h=15&seat=9. Reloading or
 * sharing the link shows the same day, hour and seat.
 */
import { isWeekday } from './dates';
import { DAY_END_HOUR, DAY_START_HOUR } from '../../worker/rules';

export interface ViewState {
  date: string | null;
  hour: number | null;
  seat: number | null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parseView(search: string): ViewState {
  const params = new URLSearchParams(search);
  const d = params.get('d') ?? '';
  const h = Number(params.get('h'));
  const s = Number(params.get('seat'));
  const date = DATE_RE.test(d) && isWeekday(d) ? d : null;
  const hour =
    params.get('h') !== null && Number.isInteger(h) && h >= DAY_START_HOUR && h < DAY_END_HOUR ? h : null;
  const seat = params.get('seat') !== null && Number.isInteger(s) && s >= 1 && s <= 10 ? s : null;
  return { date, hour, seat };
}

/** The query string for a view ("" for no state at all). */
export function viewQuery(view: { date: string; hour: number; seat: number | null }): string {
  const params = new URLSearchParams();
  params.set('d', view.date);
  params.set('h', String(view.hour));
  if (view.seat !== null) params.set('seat', String(view.seat));
  return `?${params.toString()}`;
}
