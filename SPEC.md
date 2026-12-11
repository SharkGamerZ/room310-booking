# Room 310 seat booking: spec

Users: about 11 people in one university office (room 310). Mostly used on phones.
Hosting: Cloudflare Workers (static assets + API) and Cloudflare D1. Must stay inside the free plan.

## Stack
- Vite + Svelte 5 + TypeScript front end, built to `dist/`, served as Worker static assets.
- Worker API with Hono in `worker/`. D1 binding `DB`. SQL migrations in `migrations/`.
- `wrangler.jsonc` for config. Local dev: `npm run dev` (wrangler dev with local D1).
- Booking rules live in a pure TypeScript module (`worker/rules.ts`), no D1 imports, unit tested with Vitest.
- Timezone for "today" and dates: Europe/Rome. Dates are `YYYY-MM-DD` strings.

## Room
- 5 desks, 10 seats. Window at the top of the map, door at the bottom (a 40 cm hallway leads to the door).
- Seats are numbered row by row: top row 1-5 left to right, bottom row 6-10 left to right.
- Left block: desk A (top) and desk B (bottom), horizontal, touching. Seats 1, 2 above A; 6, 7 below B.
- Middle: desk C, same size as the others but rotated vertical. Seat 3 at its top end, seat 8 at its bottom end.
- Right block: desk D (top) and desk E (bottom), horizontal, touching. Seats 4, 5 above D; 9, 10 below E.
- Narrow passage between the left block and desk C holds 4 objects: top-left "plumjuice cluster"
  (Raspberry Pi cluster), bottom-left "3D printer" with a small side desk, a small Christmas tree on
  the side desk between those two, and on the right of the passage two side desks with drawers with two
  big FPGA computers "grecale" and "maestrale" between them.
- All room geometry lives in one data file (`src/lib/layout.ts`) so the map can be redrawn later.

## People and fixed seats
- Seeded people with fixed seats: seat 1 Lorenzo, seat 4 Francesco, seat 5 Vladimiro, seat 10 Taha.
- A fixed seat is taken by its owner every weekday by default.
- The owner can mark days as "away". On those days the seat becomes bookable by anyone.
- The owner can undo "away" only while nobody has booked that seat on that day.
- Anyone else can join by typing a new name. Names are unique, case-insensitive, trimmed, 1-24 chars.

## Sign-in (no accounts)
- Environment secret `OFFICE_CODE`. First visit: enter the office code and your name.
- New name: create the person. Existing name: show "This name is already used on another device. Is it you?"
  and allow linking after confirmation.
- Server returns a random 32-byte token. Store only its SHA-256 hash in D1. Send the token as an
  httpOnly, Secure, SameSite=Lax cookie valid 400 days. Later visits go straight to the map.
- Environment secret `ADMIN_CODE` unlocks a small admin page: rename or merge people, cancel any booking,
  change fixed seats, unlink devices.

## Booking rules
- Weekdays only (Mon-Fri). From today up to the end of the week 3 weeks after the current one.
- Office hours 08:00-20:00, in 1-hour steps (constants in one place). A booking has a date, start hour, end hour.
  Default choice in the UI is "whole day" (08-20); quick presets "morning" 08-13 and "afternoon" 13-20; custom range.
- A seat can hold several bookings on one day as long as their hours do not overlap (e.g. Elia 08-13, Chiara 13-20).
- A person cannot be in two seats at overlapping hours for themselves.
- Guests: a person may book extra seats for a guest (optional guest name, shown as "Guest of <name>").
  Max 2 guest seats per person per hour. Guest bookings follow the same overlap rules per seat.
- Fixed seats: the owner is present all hours by default. The owner marks "away" for a whole day or an hour range.
  Others can book only inside the owner's away hours. The owner can undo away only for hours nobody booked.
- Book one day, or "whole week": the same seat and hours on every weekday of the shown week where that is
  possible; skipped days are listed back to the user with the reason.
- Past hours are read-only. Today, a booking cannot start before the current hour. Cancel your own booking (or
  your guest's) any time before it ends; cancelling a booking that already started cuts it at the current hour.
- Concurrency: two people booking the same seat and hours at the same moment must not both succeed. The check and
  insert are one atomic D1 statement or batch; the loser gets a clear "just taken" message and fresh data.
- Every change is written to an `events` table (who, what, seat, date, hours, guest, timestamp).

## Screens (phase 1: functional and clean, final visuals come later)
- Join screen: office code and name.
- Main screen: week switcher, Mon-Fri day tabs, the room map (SVG). Seat states, each a distinct style:
  free, taken by someone (show name), mine, fixed-owner present, fixed seat released (free).
  A seat free for part of the day shows that (e.g. a split ring or "free 13-20").
  Tapping a seat opens a bottom sheet: that seat's timeline for the day, hour choice, book this day, book the whole
  week, book for a guest, or cancel my booking. A fixed owner tapping their own seat gets "I'm away" (day, hours,
  or whole week) and "I'm back".
- No separate list under the map: the map and the seat sheet are the whole main screen.
- Admin page at `/admin`.
- Phone first (360 px wide upward), works on desktop. Light and dark mode via prefers-color-scheme.

## Later phases (do not build now)
- Phase 2: history and stats pages (occupancy over time, per-person usage, seat popularity).
- Phase 3: full visual design of the room map, colours, easter eggs.
