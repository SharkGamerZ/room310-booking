# Office stats (phase 2, first cut): spec

Round 2026-12-11, stream W6. Adds a fourth tab "Stats" next to Week, People and You.
The You tab stays the place for personal levels and badges. Stats is about the room.

## Questions it answers

1. When can I come? How many seats are free over the next 10 office days, hour by hour.
2. When is the room busy? Average people in the room per weekday and hour.
3. Which days were the fullest? The five busiest dates of the period.
4. Which desks are used? Share of office hours each of the 10 seats was taken.
5. Is the room getting fuller? Average use per week, last 8 weeks.
6. The side facts: hours fixed-seat owners were away and how much of that others used,
   guest seat-hours, closed days.
7. Me: my own days per weekday in the same period (from the existing personal stats).

Out of scope for now: per-person comparisons, exports, month and year views.

## Numbers and rules

- Window: the 8 weeks before today, finished days only, never earlier than the day the first
  person was created (so the launch week is not diluted by empty weeks before it existed).
- An office day is a Monday-Friday date that is not closed (national holiday not opened by the
  admin, or an admin closure). Closed days are not counted as empty days.
- A seat-hour is taken when a booking covers it (guests too) or when the fixed owner is in:
  not released that hour, and already a member that day. Same definition as the room view
  and the existing head counts, so the numbers agree with what people saw on the map.
- Hours are DAY_START_HOUR to DAY_END_HOUR from worker/rules.ts (07-19 today), never literals.
- Excluded: rows with demo = 1, visitors (people.visitor = 1 and guest names that are visitor
  names). Visitors are not office members everywhere else in the app.
- "Use" = taken seat-hours / (10 seats x office hours x office days).

## Privacy

Everybody in the room already sees everybody's bookings on the map, and that does not change.
The stats add nothing new about a named person:

- All aggregates are about the room, the weekday, the hour or the seat. No names in any chart.
- Fixed-seat owners appear only as a total of away hours, not who or when.
- No ranking of people, no "most active", no streak or attendance league.
- The personal card (7) uses the existing GET /api/stats, which only returns the caller's own rows.

## Views (mobile first, 390 px wide)

| # | Card | Chart |
|---|---|---|
| 1 | Next 10 office days | one row per day: day label, 12-cell hour strip (free seats per hour, light = free, dark = full), "N free at the busiest hour" |
| 2 | Busy hours | 5 weekday rows x 12 hour cells heat grid (average people), right column the day average |
| 3 | Busiest days | top 5 dates as horizontal bars (average people, peak in text) |
| 4 | Seats | the room's 10 seats as two rows (1-5 top, 6-10 bottom), each tile shaded by use, % in text, small dot for fixed seats |
| 5 | Weeks | 8 bars, average use per week, oldest left |
| 6 | Away, guests, closed | three plain number rows |
| 7 | You | your days per weekday, 5 small bars |

Charts are inline SVG or CSS grids, no chart library. Colours come from the app tokens: the heat
ramp `--h0..--h10` for people counts, `--accent` for emphasis, `--muted`, `--line`, `--surface-2`.
Every chart has a text equivalent (table or sentence) for screen readers. Light and dark work
because only tokens are used. Colour is never the only carrier: cells print their number when
there is room, seats print their percent.

## Little data and a full month

- No office day finished yet: one empty state ("Nothing to show yet"), the forecast card still works.
- Fewer than 5 office days: header says "Based on N office days", weekdays without a sample are
  hatched not zero, trend and busiest cards show a short hint instead of one lonely bar.
- A full month or more: everything shows, labels thin out instead of wrapping.

## API

`GET /api/office-stats` (signed-in, not for visitors) returns `{ history, forecast }`:

- `history`: the period aggregate. Computed from three read-only SQL statements, kept in the
  isolate per day (the Cache API does nothing on workers.dev), because finished days cannot change.
- `forecast`: the next office days, two statements by date index, computed on each request.
- `Cache-Control: private, max-age=60`. The page keeps the answer in memory for a minute.

All SQL is in worker/office-stats.ts (read only). worker/db.ts and event logging are not touched.
