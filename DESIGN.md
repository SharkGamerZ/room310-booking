# Room 310 design specification

## Direction
A warm architectural floor plan, not an admin dashboard. Paper, ink, fine drafting lines, compact controls, and generous empty space. The map is the product. Use color plus text or pattern for every status; never color alone. No new features, accounts, packages, gradients, glass effects, or decorative illustration outside the room.

## Color tokens
All body text pairs meet 4.5:1; large text and control boundaries meet at least 3:1. Muted text is never used below 12 px. Verified token pairs: minimum listed body text 5.70:1, primary action 7.61:1 light and 8.99:1 dark, strong control boundary 3.07:1 light and 4.06:1 dark.

| Token | Light | Dark | Use |
|---|---|---|---|
| `bg` | `#F4F2EC` | `#11181D` | page |
| `surface` | `#FFFEFB` | `#182229` | cards, inputs |
| `raised` | `#FFFFFF` | `#202C34` | sheet, popovers |
| `ink` | `#18232D` | `#F1F3F2` | primary text |
| `muted` | `#53616B` | `#B8C2C8` | secondary text |
| `line` | `#D4D6D1` | `#3B4952` | dividers |
| `line-strong` | `#89949B` | `#71828D` | control boundaries |
| `accent` | `#245782` | `#A7CDF0` | action, selected |
| `accent-hover` | `#1C466A` | `#C2DFF7` | hover |
| `accent-pressed` | `#143650` | `#8AB8DC` | pressed |
| `on-accent` | `#FFFFFF` | `#12293B` | text on accent |
| `accent-soft` | `#E3EDF5` | `#213B50` | selected background |
| `accent-soft-ink` | `#19466D` | `#D0E8FA` | text on selected background |
| `focus` | `#A84E00` | `#FFC66D` | 3 px focus ring |
| `danger` | `#993535` | `#F0A5A1` | destructive text |
| `danger-soft` | `#F8E6E3` | `#452829` | destructive background |
| `success` | `#226149` | `#8AD5B4` | confirmation |
| `success-soft` | `#E2F0E8` | `#1D382C` | confirmation background |
| `scrim` | `rgba(15,25,32,.48)` | `rgba(0,0,0,.64)` | modal backdrop |

Seat tokens, light then dark. Borders are 2 px; selected adds a 3 px accent outer ring.
- Free: fill `#FFFFFF` / `#1C272E`, border `#71828B` / `#8A9AA4`, ink `#18232D` / `#F1F3F2`, 6 px status dot `#267259` / `#75C7A5`.
- Mine: fill `#DDF2EA` / `#173C35`, border `#16705B` / `#62BEA2`, ink `#124A3E` / `#C8F2E3`; label `Yours`.
- Booked: fill `#E8EAED` / `#2A333A`, border `#8B969F` / `#75838D`, ink `#3F4B54` / `#D0D7DB`; two 45-degree hatch lines at 8 px spacing.
- Fixed: fill `#F4E9D3` / `#3C3222`, border `#8C5D17` / `#D0A256`, ink `#60400E` / `#F4D8A6`; small lock/keyline person icon plus owner name.
- Released: fill `#E3F1E7` / `#1C3629`, border `#2D7350` / `#72C596`, ink `#1F5B3C` / `#C2ECD3`; dashed border and `Released` label.
- Part-free: free fill, border `#2D7350` / `#72C596`; split 6 px dot, half success and half line-strong; visible free range.
- Unavailable/past: fill `surface`, border `line`, ink `muted`, 45 percent fill opacity. Text remains 100 percent opacity. Past seats remain clickable and keyboard-focusable for their read-only timeline, with `read-only` in the accessible label, but have no hover translation or booking action.
- Hover: translate Y `-1px`, border `accent`, shadow `seat-hover`. Pressed: translate Y `0`, scale `.98`.

## Type and iconography
- Font: `ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`. Numbers and time ranges: `ui-monospace, "SFMono-Regular", Consolas, monospace`.
- Scale: 11/14 px 600 uppercase labels, tracking `.08em`; 12/16 px 500 metadata; 13/18 px 500 secondary; 14/20 px 400 body small; 16/24 px 400 body; 18/24 px 600 card title; 22/28 px 650 sheet title; 28/34 px 700 page title; 36/40 px 700 join title only.
- Minimum map label 10/12 px 600; seat number 14/18 px 700 at phone and 18/22 px at 900 px and up. Truncate names to one line with ellipsis; full name remains in accessible name and sheet.
- Icons: inline SVG, 20 px default, 16 px compact, 1.75 px round strokes. No emoji as interface icons. Room objects may use simple geometric SVG marks.

## Space, shape, elevation, motion
- Spacing scale: `2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48, 64 px`. Page gutter 16 px at 360, 24 px at 600, 32 px at 900.
- Radii: inputs/buttons 10 px; tabs 8 px; cards 16 px; seats 10 px; sheet 24 px top corners; pills 999 px.
- Controls: 44 px minimum target, primary 48 px; compact icon button 44x44 px. Inputs 48 px with 12 px horizontal padding.
- `card` light `0 1px 2px rgba(20,30,36,.05), 0 8px 24px rgba(20,30,36,.05)`; dark `0 1px 2px rgba(0,0,0,.3), 0 8px 24px rgba(0,0,0,.18)`.
- `seat-hover` `0 4px 10px rgba(20,30,36,.14)`; dark uses `rgba(0,0,0,.32)`.
- `sheet` `0 -12px 48px rgba(15,25,32,.20)`; dark `0 -12px 48px rgba(0,0,0,.44)`.
- Durations: press 120 ms; hover/color 180 ms; tabs 200 ms; sheet 240 ms; toast 200 ms. Ease standard `cubic-bezier(.2,0,0,1)`, sheet entry `cubic-bezier(.16,1,.3,1)`, exit `cubic-bezier(.4,0,1,1)`.
- Sheet enters from 24 px below with opacity 0 to 1; no map movement. Under `prefers-reduced-motion: reduce`, all motion is 0 ms.

## Responsive composition
- Base 360 px. Header height 64 px, one row: wordmark left, signed-in identity right. Main bottom padding 32 px plus safe area.
- Week navigation is a 44 px arrow/label row, then four 44 px week chips in one row with 4 px gaps. Chips show only `This week`, `+1 week`, `+2 weeks`, `+3 weeks`; their ranges move to accessible names. Five day tabs follow in one 52 px row, equal widths, 4 px gaps; show weekday abbreviation and day number. Neither row horizontally scrolls.
- Map card follows after 16 px. Card padding 12 px at 360, 20 px at 600, 24 px at 900. SVG width 100 percent, aspect ratio `1 / 1.05` at phone, minimum 320 px tall, maximum 620 px tall. Center the floor plan if the desktop column is wider than its useful drawing area.
- At 900 px: content max-width 1180 px; two columns, 280 px date/control rail and flexible map, gap 24 px. Rail stays in flow, not sticky. Header and map align to the same grid.
- At 1280 px: content max-width 1180 px. Do not stretch seats or type beyond the map maximum.
- Sheet at under 600 px: fixed bottom, width 100 percent, max-height `min(82dvh, 720px)`, internal scroll, safe-area padding. At 600 px and up: fixed right panel 440 px wide, full height minus 24 px, margin 12 px, radius 20 px.
- Join at 900 px: centered 440 px form card with a separate 360 px room introduction to its left; below 900 px only the introduction and form, max-width 480 px.

## Room map
- Architectural wall outline 3 px `ink`; interior drafting grid 16 px at 4 percent light and 6 percent dark opacity. Window centered at top, door centered at bottom, both labeled. Preserve the geometry in `src/lib/layout.ts` unless a visual-only SVG adjustment is required.
- Desks: light fill `#E8E2D7`, dark fill `#303B40`; 1.5 px border `line-strong`, 6 px radius. A subtle inner line identifies desk edges A through E. Desk letters are 10 px uppercase metadata.
- Seats remain at least 48x56 px at 360 px, with 4 px minimum separation. Seat number leads; status/name is second. Tap anywhere on the seat shape. Part-free is the two-line exception at phone: `Free` above a compact range such as `13–20`; desktop may use one line `Free 13–20`. Full accessible title retains `Free 13:00–20:00`.
- Show the passage objects at low visual emphasis: `plumjuice`, `3D printer`, `grecale`, `maestrale`; Christmas tree geometric mark without a visible label. Object labels are 9/11 px and may hide below 380 px, but accessible labels remain.
- A single wrapping legend above the map, not a seat list: `Free`, `Part-free`, `Yours`, `Booked`, `Fixed`, `Released`. Each item has its actual swatch. Legend gap 8x12 px.
- Map footer exact text: `Select a seat to see times and book.` Show `Read-only view` instead for a past day.

## Seat sheet timeline and actions
- Replace repeated hourly cards with one linear 12-segment timeline. Segments fill the available width equally, are 40 px tall with 2 px gaps, and show hour numbers at 10/12 px plus a 6 px status mark. Use the same fill/pattern language as map seats. Each segment has an accessible label `{HH:mm}–{HH:mm}: {Free|Yours|name|Guest}` and a title tooltip.
- Put `08:00`, `12:00`, `16:00`, `20:00` on one small axis row beneath the segments. Keep the existing free-range summary and `Bookings on this seat` details below it.
- Booking section has 24 px top separation. Presets are 44 px chips with 8 px gaps, wrapping without overflow. Time selects sit in two equal columns with 12 px gaps. Guest name appears only when requested.
- Status banners keep the existing correct sentences: `Free all day`, `Booked by {name}`, `Booked by you`, `Fixed seat of {name}`, `Your fixed seat`, `{name} is away: this fixed seat is free all day`, `Partly free: {range}`. Never compose them from the map status label. A fully booked future day says `This seat has no free hours on this day.`; keep `This seat has no free hours left today.` for today.
- Sheet header stays visible. Booking/away primary and week actions occupy a sticky bottom footer with 12 px padding, 1 px line top border, and raised background; the content scrolls beneath it. At 360x780 both actions must be reachable and the primary visible on open where content length allows.

## Component states
- Primary button: accent fill/on-accent text; hover accent-hover; pressed accent-pressed and scale `.99`; disabled surface fill, muted text, line border, no shadow. Loading preserves width and says `Booking…` or `Saving…`.
- Secondary button: surface fill, ink text, line-strong border; hover accent-soft and accent border. Destructive uses danger text/border, danger-soft hover.
- Inputs: surface, line-strong 1 px, ink; hover ink border; focus 2 px accent border plus 3 px focus outer ring; disabled muted on bg; error danger border and 13 px danger message. Placeholder uses muted.
- Day tabs: default transparent/muted; hover surface; selected accent-soft, accent-soft-ink, 2 px accent bottom inset; current unselected day has a 4 px accent dot; disabled muted with no dot animation.
- Focus-visible everywhere: 3 px focus ring, 2 px offset. Never remove outlines without this replacement.
- Toast: raised surface, 16 px radius, 16 px padding, card shadow; success/danger 4 px leading bar; role status for success and alert for errors.
- Empty/loading states use text, not spinners alone: `Loading room 310…`, `Loading the room…`, `No upcoming bookings.`, `No devices.`

## Exact interface copy
- Brand: `Room 310`; supporting label `Seat booking`; join title `Find your place.`; join intro `Book a seat in the office, for a day or the whole week.`; desktop facts `10 seats`, `Monday to Friday`, `08:00–20:00`.
- Join labels/actions: `Office code`, `Your name`, `Enter the room`, `Signing in…`; confirmation `This name is already used on another device. Is it you?`, `Yes, it's me`, `Linking…`, `Use another name`. Keep `No password, no account. This device stays signed in for 400 days.`
- Navigation: `Previous week`, `Next week`; week chips `This week`, `+1 week`, `+2 weeks`, `+3 weeks`; dynamic week label `{d MMM} – {d MMM}`; dynamic day tab `{MON|TUE|WED|THU|FRI}` and `{d}`.
- Identity: `Signed in as {name}` on wide layouts, `{name}` on phone; action `Sign out` only if functionality already exists. Do not invent a settings menu.
- Map: `Floor plan`, `Window`, `Door`, `40 cm hallway`, `plumjuice`, `3D printer`, `grecale`, `maestrale`.
- Seat sheet: `Seat {n}`, `{Weekday} {d} {Month}`, `Timeline`, `Book this seat`, `Whole day`, `Morning`, `Afternoon`, `Custom`, `From`, `To`, `Book for a guest`, `Guest name (optional)`, `Book this day`, `Book the whole week`, `I'm away these hours`, `I'm away the whole week`, `I'm back`, `Cancel`, `End now`, `Close seat details`.
- Time display uses 24-hour `HH:mm` and an en dash range, for example `08:00–13:00`. Availability strings: `Free {range}`, `Booked {range} by {name}`, `Guest of {name}`, `Yours {range}`, `Released {range}`, `Available {range}`.
- Keep all existing dynamic booking, away, skip, cancellation, confirmation, server, and rule messages verbatim. Restyle their notices and toasts without rewriting workflows.
- Admin: `Room 310`, `Admin`, `Back to map`, `Lock`, `Admin code`, `Unlock admin`, `People and fixed seats`, `Merge people`, `Upcoming bookings`, `Devices`, `Away hours`, `Merge`, `Unlink`, `Cancel`, `Save`. Keep all existing confirmation and error messages exact; restyle rather than rewrite admin workflows.

## Administration
- Use the same 64 px header and 1180 px content grid as booking. Locked admin is a single 480 px maximum card, 24 px padding, positioned 64 px below the header on phone and centered horizontally at every size.
- Unlocked admin has a 16 px vertical section rhythm. `People and fixed seats` and `Upcoming bookings` are full-width cards; `Merge people`, `Devices`, and `Away hours` use a 2-column grid at 900 px with 24 px gaps, then stack below 900 px.
- Person rows are 72 px minimum on desktop with name input flexible, fixed-seat select 140 px, and save action 96 px. Below 600 px each becomes a card with full-width name input and a 140 px select plus 96 px action row.
- Booking tables keep 44 px row targets and 12 px cell padding. Below 600 px use labelled booking cards, never horizontal table scrolling. Device IDs and person IDs are 11 px monospace, truncated with full value in title.
- Destructive inline actions use danger text and a 44 px target, not solid red fills. Native confirmation wording and all admin operations remain unchanged.

## Acceptance
At 360 px there is no horizontal page scroll, clipped sheet action, overlapping map label, or target below 44 px. At 1280 px the map dominates without a sparse sidebar. Light and dark preserve identical geometry and status meaning. Keyboard order follows header, week, days, map, sheet; Escape closes the sheet and returns focus to its seat. Dynamic 24-character names and all feedback strings wrap or truncate without covering actions.

## Round 3: one language (supersedes the notes above where they differ)

The shipped look is the Sapienza palette (round 4): brand red `#822433` (the official rosso Sapienza) for actions, the selected day and "yours"; warm ivory and grey neutrals; a restrained gold (`--gold`) for today marks, badges and the suggested star; the oak floor and dark red wall of the map. `src/app.css` is the truth, and `tests/palette.test.ts` keeps it honest (AA text on every surface in light and dark, seat states apart in brightness, an 11-step heat ramp with equal L* steps).

Why "yours" is the brand red and not a second colour: a gold "yours" was tried and read well on the map, but it sat only 1.35:1 from the sand of a taken seat, and the seat panel (red picks) would have needed a second "mine" colour. Red against sand is 5.9:1, so free (white), taken (sand) and yours (red) differ in brightness as well as hue. In the hour strip, hours taken by someone else are a neutral dark grey with hatching and the person's initial, never red.

- **Radii:** `--r-sm` 8 (chips), `--r-md` 12 (buttons, inputs, tabs, tiles, day buttons), `--r-lg` 18 (cards, menus), `--r-sheet` 22 (phone sheets), 999 (pills, avatars).
- **Buttons, three kinds, in `app.css`:** `.ui-btn` (secondary: surface, strong border, hover accent-soft), `.ui-btn.primary` (accent), `.ui-link` (quiet underlined action). `.ui-btn.danger` for Cancel. `.ui-btn.act` is the two-line action (label, then details). 44 px minimum everywhere, 48 px for the one big booking button. One focus ring (3 px, 2 px offset), set once for every control.
- **Tabs:** `.tabs` is the segmented control. Phone week sheet and desktop side card both use it with the same three tabs: Week, People, You.
- **Type scale:** 11 uppercase labels, 12 and 13 metadata, 14 buttons and body, 15 body, 18 card titles (serif), 22 wordmark. No half sizes.
- **Motion:** press 120 ms, hover and colour 180 ms, tabs and fades 200 ms, sheets 260 ms. Standard ease for state changes, `--ease-sheet-in` for things that arrive. `prefers-reduced-motion` sets every duration to 0 (global rule at the end of `app.css`).
- **Desktop at 1280 x 800:** map card on the left with the day buttons, the hour and the legend. On the right a seat card of fixed height (idle: pick a seat, free seats at this hour or the usual-seat and same-as-last-week buttons, then My day; with a seat: the seat panel), and under it one tabbed card (Week heatmap, People, You). Selecting a seat never moves anything. Below 960 px the order is map, seat card, tabs.
- **Words:** Free, Taken, Yours, Fixed, Released (legend, seats and sheet say the same). Actions: Book, Cancel, Move here, Book both (split day). Sentence case everywhere. Times: `08:00–13:00` in buttons, chips and headers; `08–13` in lists and one-line summaries.
- **Closed chip:** the chip next to the hour always speaks about now, never about the hour on screen. Inside 08:00 to 20:00: Now (or a Now button when another hour is shown). Before opening: Closed now, and the view shows today at 08:00. After closing: the app opens on the next weekday at 08:00, and the chip is the way back (Today). The chip's tooltip gives the opening hours. A weekend opens on Monday.
- **Insights:** quietest and busiest half day (weekday morning 08 to 13, afternoon 13 to 20) come from one table of averages, rounded to whole people, so the two sentences and the chart can never disagree. Nothing is claimed until each weekday has two finished days of history, or when all half days look the same.
- **Person colours:** a small ring dot at the top left of a taken seat, the same colour as the person's avatar in People. It never carries status: the seat fill, border and text do.
