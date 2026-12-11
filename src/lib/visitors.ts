/**
 * De Sensi and Pontarelli are visitors, not office members (worker/rules.ts,
 * people.visitor). The worker never sends them; this keeps an old or cached
 * reply from showing them in People, search, seat pickers, stats or the heatmap.
 */
import { isVisitorName } from '../../worker/rules';
import type { WeekData } from './api';

export function withoutVisitors(week: WeekData): WeekData {
  const hidden = new Set(week.people.filter((person) => isVisitorName(person.name)).map((person) => person.id));
  const people = week.people.filter((person) => !hidden.has(person.id));
  const bookings = week.bookings.filter(
    (entry) => !hidden.has(entry.personId) && !(entry.isGuest && entry.guestName !== null && isVisitorName(entry.guestName))
  );
  const away = week.away.filter((entry) => !hidden.has(entry.personId));
  if (
    people.length === week.people.length &&
    bookings.length === week.bookings.length &&
    away.length === week.away.length
  ) {
    return week;
  }
  return { ...week, people, bookings, away };
}
