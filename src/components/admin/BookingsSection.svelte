<script lang="ts">
  /**
   * Section "Bookings": act for someone. Pick the person first (search), then see their week, bookings and away
   * hours together, and act on a day: book, move, cancel, mark away, clear away, or do the same for the whole week.
   * The second tab lists every upcoming booking of the office, grouped by day. All writes go through ActionSheet
   * and the W37 endpoints (dry run preview, same rules as the main page, logged "by admin").
   */
  import { api, type AdminPerson, type BookingView } from '../../lib/api';
  import { matchesQuery } from '../../lib/admin-nav';
  import { mediumDate, weekChipLabel, weekRange } from '../../lib/dates';
  import { colorOverridesOf, personColor } from '../../lib/people-colors';
  import { bookableWeeks, formatHourRange, startOfWeek, weekdaysOfWeek } from '../../../worker/rules';
  import ActionSheet from './ActionSheet.svelte';
  import { admin, adminFetch } from './store.svelte';

  type SheetState = { mode: 'book' | 'away' | 'edit' | 'cancel'; person: AdminPerson; date?: string; scope?: 'day' | 'week'; editing?: BookingView };

  const data = $derived(admin.data!);
  const colours = $derived(colorOverridesOf(data.people));
  const all = $derived(admin.route.arg === 'all');
  const personId = $derived(admin.route.arg && !all ? admin.route.arg : '');
  const person = $derived(data.people.find((entry) => entry.id === personId) ?? null);
  const weeks = $derived(bookableWeeks(data.today));

  let query = $state('');
  let week = $state(startOfWeek(admin.data!.today));
  let sheet = $state<SheetState | null>(null);
  let daysShown = $state(6);
  let allQuery = $state('');

  // Back or a link to another person closes the sheet that belongs to the old one.
  $effect(() => {
    void admin.route.arg;
    sheet = null;
  });

  const people = $derived(
    [...data.people].sort((a, b) => a.name.localeCompare(b.name)).filter((entry) => matchesQuery(entry.name, query))
  );

  function todayLine(entry: AdminPerson): { text: string; tone: 'ok' | 'away' | '' } {
    const away = data.releases.filter((range) => range.personId === entry.id && range.date === data.today);
    const booking = data.bookings.find((item) => item.personId === entry.id && item.date === data.today);
    if (booking) return { text: `Today: seat ${booking.seat}, ${formatHourRange(booking.startHour, booking.endHour)}`, tone: 'ok' };
    if (entry.fixedSeat !== null) {
      if (away.length > 0) return { text: `Seat ${entry.fixedSeat}, away today`, tone: 'away' };
      return { text: `Seat ${entry.fixedSeat} is theirs`, tone: 'ok' };
    }
    return { text: 'Nothing booked today', tone: '' };
  }

  function closedOn(day: string): string {
    return data.closedDays.find((entry) => entry.date === day)?.label ?? '';
  }

  const days = $derived(weekdaysOfWeek(week));
  const weekIndex = $derived(weeks.indexOf(week));
  const weekBookings = $derived(person ? data.bookings.filter((item) => item.personId === person.id && days.includes(item.date)) : []);

  function bookingsOf(day: string): BookingView[] {
    if (!person) return [];
    return data.bookings.filter((item) => item.personId === person.id && item.date === day).sort((a, b) => a.startHour - b.startHour);
  }

  function awayOf(day: string) {
    if (!person) return [];
    return data.releases.filter((range) => range.personId === person.id && range.date === day).sort((a, b) => a.startHour - b.startHour);
  }

  async function done(message: string): Promise<void> {
    admin.say(message);
    await admin.refresh();
  }

  async function cancel(booking: BookingView): Promise<void> {
    const yes = await admin.ask({
      title: 'Cancel this booking?',
      body: `${booking.name}, seat ${booking.seat} on ${mediumDate(booking.date)}, ${formatHourRange(booking.startHour, booking.endHour)}. The seat becomes free for everyone.`,
      confirm: 'Cancel booking',
      danger: true
    });
    if (!yes) return;
    await admin.run(() => api.adminCancelBooking(booking.id), 'Booking cancelled.');
  }

  async function clearAway(range: { date: string; startHour: number; endHour: number }): Promise<void> {
    if (!person) return;
    const name = person.name;
    await admin.run(
      () =>
        adminFetch('/api/admin/away', {
          method: 'POST',
          json: { personId: person.id, date: range.date, startHour: range.startHour, endHour: range.endHour, away: false }
        }),
      `Away hours cleared for ${name}.`
    );
  }

  // The list of every upcoming booking.
  const allGroups = $derived.by(() => {
    const groups = new Map<string, BookingView[]>();
    for (const booking of data.bookings) {
      if (!matchesQuery(booking.name, allQuery)) continue;
      const list = groups.get(booking.date) ?? [];
      list.push(booking);
      groups.set(booking.date, list);
    }
    return [...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, list]) => ({ date, list: list.sort((a, b) => a.startHour - b.startHour || a.seat - b.seat) }));
  });

  function edit(booking: BookingView): void {
    const owner = data.people.find((entry) => entry.id === booking.personId);
    if (owner) sheet = { mode: 'edit', person: owner, editing: booking };
  }
</script>

<div class="bk" class:picked={person !== null && !all}>
<div class="adm-head">
  <div>
    <h2 class="adm-title">Bookings</h2>
    <p class="adm-hint">Pick a person, see their week, act for them. Same rules as the main page: a conflict is shown, never overridden. Logged as done by admin.</p>
  </div>
  <nav class="adm-seg" aria-label="Bookings views">
    <a href="#bookings" aria-current={all ? undefined : 'page'}>Act for someone</a>
    <a href="#bookings/all" aria-current={all ? 'page' : undefined}>All upcoming</a>
  </nav>
</div>

{#if all}
  <div class="adm-card">
    <label class="adm-search bk-all-search">
      <span class="visually-hidden">Find a person</span>
      <input type="search" placeholder="Find a person" bind:value={allQuery} autocomplete="off" />
    </label>
    {#if data.bookings.length === 0}
      <p class="adm-empty">
        <strong>No upcoming bookings.</strong>
        Book a seat for someone from their week.
        <br /><a class="button button-secondary" href="#bookings">Act for someone</a>
      </p>
    {:else if allGroups.length === 0}
      <p class="adm-empty"><strong>Nobody called “{allQuery}” has a booking.</strong>Try another name.</p>
    {:else}
      {#each allGroups.slice(0, daysShown) as group (group.date)}
        <section class="bk-group" aria-label={mediumDate(group.date)}>
          <h3 class="bk-group-title">
            {mediumDate(group.date)}
            <span class="adm-meta">{group.list.length} booking{group.list.length === 1 ? '' : 's'}</span>
            {#if group.date === data.today}<span class="adm-pill ok">Today</span>{/if}
          </h3>
          <ul class="adm-rows">
            {#each group.list as booking (booking.id)}
              <li class="adm-row">
                <div class="adm-who">
                  <strong>
                    <i class="adm-dot" style:background={personColor(booking.name, colours)}></i>
                    {booking.name}{booking.isGuest ? ` (guest${booking.guestName ? `: ${booking.guestName}` : ''})` : ''}
                  </strong>
                  <small class="adm-mono">Seat {booking.seat} · {formatHourRange(booking.startHour, booking.endHour)}</small>
                </div>
                <div class="adm-acts">
                  <button class="button button-tiny button-secondary" type="button" disabled={admin.busy} onclick={() => edit(booking)}>Move</button>
                  <button class="button button-tiny button-danger" type="button" disabled={admin.busy} onclick={() => void cancel(booking)}>Cancel</button>
                </div>
              </li>
            {/each}
          </ul>
        </section>
      {/each}
      {#if allGroups.length > daysShown}
        <button class="button button-secondary button-wide bk-more" type="button" onclick={() => (daysShown += 6)}>
          Show more days ({allGroups.length - daysShown} left)
        </button>
      {/if}
    {/if}
  </div>
{:else}
  <div class="bk-split" class:picked={person !== null}>
    <aside class="adm-card bk-people" aria-label="People">
      <label class="adm-search">
        <span class="visually-hidden">Find a person</span>
        <input type="search" placeholder="Find a person" bind:value={query} autocomplete="off" />
      </label>
      {#if people.length === 0}
        <p class="adm-empty"><strong>Nobody called “{query}”.</strong>Check the spelling, or add the person in People.</p>
      {:else}
        <ul class="bk-list">
          {#each people as entry (entry.id)}
            {@const line = todayLine(entry)}
            <li>
              <a class="bk-person" href={`#bookings/${encodeURIComponent(entry.id)}`} aria-current={entry.id === personId ? 'page' : undefined}>
                <i class="adm-dot flush" style:background={personColor(entry.name, colours)}></i>
                <span class="bk-person-text">
                  <strong>{entry.name}</strong>
                  <small class={line.tone}>{line.text}</small>
                </span>
                <span class="bk-chev" aria-hidden="true">›</span>
              </a>
            </li>
          {/each}
        </ul>
      {/if}
    </aside>

    <div class="bk-week-pane">
      {#if !person}
        <p class="adm-empty bk-prompt">
          <strong>Choose someone to act for.</strong>
          You will see their bookings and away hours for the week, and can book, move, cancel or free a seat.
        </p>
      {:else}
        <div class="adm-card bk-week">
          <a class="adm-back bk-back" href="#bookings">‹ All people</a>
          <div class="bk-who">
            <i class="adm-dot flush" style:background={personColor(person.name, colours)}></i>
            <div>
              <h3>{person.name}</h3>
              <p class="adm-sub">{person.fixedSeat !== null ? `Fixed seat ${person.fixedSeat}` : 'No fixed seat'} · {todayLine(person).text}</p>
            </div>
          </div>

          <div class="bk-weeknav">
            <button class="icon-button" type="button" aria-label="Previous week" disabled={weekIndex <= 0} onclick={() => (week = weeks[weekIndex - 1])}>‹</button>
            <p class="bk-weeklabel" aria-live="polite">
              <strong>{weekChipLabel(weekIndex)}</strong>
              <span class="adm-meta">{weekRange(week)}</span>
            </p>
            <button class="icon-button" type="button" aria-label="Next week" disabled={weekIndex >= weeks.length - 1} onclick={() => (week = weeks[weekIndex + 1])}>›</button>
          </div>

          <ol class="bk-days">
            {#each days as day (day)}
              {@const closed = closedOn(day)}
              {@const past = day < data.today}
              {@const open = !past && closed === ''}
              {@const list = bookingsOf(day)}
              {@const away = awayOf(day)}
              <li class="bk-day" class:today={day === data.today} class:off={!open} class:past>
                <div class="bk-day-head">
                  <strong>{mediumDate(day)}</strong>
                  {#if day === data.today}<span class="adm-pill ok">Today</span>{/if}
                  {#if closed}<span class="adm-pill warn">Closed: {closed}</span>{:else if past}<span class="adm-pill">Past</span>{/if}
                </div>
                <div class="bk-day-body">
                  {#each list as booking (booking.id)}
                    <div class="bk-item">
                      <span class="bk-what">
                        <strong>Seat {booking.seat}</strong>
                        <span class="adm-mono">{formatHourRange(booking.startHour, booking.endHour)}</span>
                        {#if booking.isGuest}<span class="adm-pill">Guest{booking.guestName ? `: ${booking.guestName}` : ''}</span>{/if}
                      </span>
                      {#if open}
                        <span class="adm-acts">
                          <button class="button button-tiny button-secondary" type="button" disabled={admin.busy} aria-label={`Move the booking of ${mediumDate(day)}`} onclick={() => edit(booking)}>Move</button>
                          <button class="button button-tiny button-danger" type="button" disabled={admin.busy} aria-label={`Cancel the booking of ${mediumDate(day)}`} onclick={() => void cancel(booking)}>Cancel</button>
                        </span>
                      {/if}
                    </div>
                  {/each}
                  {#each away as range (range.startHour)}
                    <div class="bk-item">
                      <span class="bk-what">
                        <span class="adm-pill away">Away</span>
                        <span class="adm-mono">{formatHourRange(range.startHour, range.endHour)}</span>
                        <span class="adm-meta">seat {person.fixedSeat} freed</span>
                      </span>
                      {#if open}
                        <span class="adm-acts">
                          <button class="button button-tiny button-secondary" type="button" disabled={admin.busy} aria-label={`Clear away hours of ${mediumDate(day)}`} onclick={() => void clearAway(range)}>Clear away</button>
                        </span>
                      {/if}
                    </div>
                  {/each}
                  {#if list.length === 0 && away.length === 0}
                    <p class="adm-meta bk-none">{person.fixedSeat !== null ? `Seat ${person.fixedSeat} is theirs.` : 'No booking.'}</p>
                  {/if}
                  {#if open}
                    <div class="adm-acts bk-add">
                      <button class="button button-tiny button-secondary" type="button" disabled={admin.busy} onclick={() => (sheet = { mode: 'book', person, date: day, scope: 'day' })}>Book a seat</button>
                      {#if person.fixedSeat !== null}
                        <button class="button button-tiny button-secondary" type="button" disabled={admin.busy} onclick={() => (sheet = { mode: 'away', person, date: day, scope: 'day' })}>Free the seat</button>
                      {/if}
                    </div>
                  {/if}
                </div>
              </li>
            {/each}
          </ol>

          <div class="bk-week-acts">
            <button class="button" type="button" disabled={admin.busy} onclick={() => (sheet = { mode: 'book', person, date: days.find((d) => d >= data.today && closedOn(d) === '') ?? days[0], scope: 'week' })}>Book the whole week</button>
            {#if person.fixedSeat !== null}
              <button class="button button-secondary" type="button" disabled={admin.busy} onclick={() => (sheet = { mode: 'away', person, date: days.find((d) => d >= data.today && closedOn(d) === '') ?? days[0], scope: 'week' })}>Free the seat all week</button>
            {/if}
            <button class="button button-danger" type="button" disabled={admin.busy || weekBookings.length === 0} onclick={() => (sheet = { mode: 'cancel', person, date: days[0] })}>
              Cancel the week{weekBookings.length > 0 ? ` (${weekBookings.length})` : ''}
            </button>
          </div>
        </div>
      {/if}
    </div>
  </div>
{/if}

</div>

{#if sheet}
  {#key `${sheet.mode}-${sheet.person.id}-${sheet.editing?.id ?? ''}-${sheet.date ?? ''}-${sheet.scope ?? ''}`}
    <ActionSheet
      person={sheet.person}
      mode={sheet.mode}
      date={sheet.date ?? ''}
      scope={sheet.scope ?? 'day'}
      editing={sheet.editing ?? null}
      onclose={() => (sheet = null)}
      ondone={done}
    />
  {/key}
{/if}

<style>
  .bk-split {
    display: grid;
    min-width: 0;
    gap: 16px;
  }

  /* Phone: one step at a time. The list, then the week of the person you picked. */
  .bk-split.picked .bk-people {
    display: none;
  }

  .bk-split:not(.picked) .bk-week-pane {
    display: none;
  }

  .bk-people {
    display: grid;
    align-content: start;
    gap: 8px;
  }

  .bk-list {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .bk-person {
    display: flex;
    min-height: 60px;
    align-items: center;
    gap: 12px;
    padding: 8px 10px;
    border-radius: 10px;
    color: var(--ink);
    text-decoration: none;
  }

  .bk-person:hover {
    background: var(--surface-2);
  }

  .bk-person[aria-current='page'] {
    background: var(--accent-soft);
    color: var(--accent-soft-ink);
  }

  .bk-person-text {
    display: flex;
    min-width: 0;
    flex: 1 1 auto;
    flex-direction: column;
  }

  .bk-person strong {
    font-size: 15px;
    font-weight: 600;
    line-height: 20px;
  }

  .bk-person small {
    overflow: hidden;
    color: var(--muted);
    font-size: 13px;
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .bk-person[aria-current='page'] small {
    color: inherit;
  }

  .bk-chev {
    color: var(--muted);
    font-size: 22px;
  }

  .bk-prompt {
    display: none;
  }

  .bk-back {
    margin-bottom: 4px;
  }

  .bk-who {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 12px;
  }

  .bk-who h3 {
    font-size: 20px;
    line-height: 26px;
  }

  .bk-weeknav {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 12px;
    padding: 4px;
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 12px;
  }

  .bk-weeklabel {
    display: flex;
    flex-direction: column;
    align-items: center;
    margin: 0;
    font-size: 14px;
    line-height: 18px;
    text-align: center;
  }

  .bk-days {
    display: grid;
    gap: 10px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .bk-day {
    display: grid;
    min-width: 0;
    gap: 8px;
    padding: 12px;
    border: 1px solid var(--line);
    border-radius: 12px;
  }

  .bk-day.today {
    border-color: var(--accent);
    box-shadow: inset 3px 0 0 var(--accent);
  }

  .bk-day.off {
    background: var(--surface-2);
  }

  .bk-day.past {
    padding-block: 6px;
  }

  .bk-day.off .bk-none {
    display: none;
  }

  .bk-day.off .bk-day-body:not(:has(.bk-item)) {
    display: none;
  }

  @media (max-width: 899px) {
    .bk.picked :global(.adm-head) {
      display: none;
    }
  }

  .bk-day-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    font-size: 15px;
    line-height: 22px;
  }

  .bk-day-body {
    display: grid;
    gap: 8px;
  }

  .bk-item {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px 12px;
  }

  .bk-what {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 10px;
    font-size: 14px;
    line-height: 20px;
  }

  .bk-none {
    margin: 0;
  }

  .bk-add {
    margin-top: 2px;
  }

  .bk-week-acts {
    display: grid;
    gap: 8px;
    margin-top: 16px;
    padding-top: 16px;
    border-top: 1px solid var(--line);
  }

  .bk-group {
    margin-top: 16px;
  }

  .bk-group-title {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 10px;
    margin: 0 0 4px;
    font-size: 15px;
    font-weight: 650;
  }

  .bk-all-search {
    margin-bottom: 4px;
  }

  .bk-more {
    margin-top: 16px;
  }

  small.ok {
    color: var(--success);
  }

  small.away {
    color: var(--accent);
  }

  @media (min-width: 900px) {
    .bk-split {
      grid-template-columns: 300px minmax(0, 1fr);
      align-items: start;
    }

    .bk-split.picked .bk-people,
    .bk-split:not(.picked) .bk-week-pane {
      display: grid;
    }

    .bk-prompt {
      display: block;
      padding: 48px 24px;
    }

    .bk-back {
      display: none;
    }

    .bk-people {
      position: sticky;
      top: 16px;
      max-height: calc(100dvh - 32px);
      overflow-y: auto;
    }

    .bk-day {
      grid-template-columns: 190px minmax(0, 1fr);
      align-items: start;
      gap: 16px;
    }

    .bk-week-acts {
      grid-template-columns: repeat(3, auto);
      justify-content: start;
    }
  }
</style>
