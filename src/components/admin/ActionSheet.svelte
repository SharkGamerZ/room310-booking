<script lang="ts">
  /**
   * The sheet that acts for one person: book a seat, mark or clear away hours, move a booking, cancel a week,
   * for one day or a whole week. Opened from the week board of the Bookings section. Lives in the admin chunk only.
   *
   * Every answer comes from the worker (worker/admin-bookings.ts): the same rules as the normal flow. The sheet
   * asks for a dry run while the form changes and lists every day with its conflict; saving writes nothing the
   * preview did not show as allowed. The seat chips use the same rules.ts to dim seats that cannot be booked.
   */
  import { untrack } from 'svelte';
  import type { AdminPerson, BookingView } from '../../lib/api';
  import { mediumDate, weekRange } from '../../lib/dates';
  import {
    bookableWeeks,
    canBook,
    formatHour,
    formatHourRange,
    hourInRome,
    hoursInRange,
    HOURS,
    startOfWeek,
    weekdaysOfWeek,
    type RoomState
  } from '../../../worker/rules';
  import Sheet from './Sheet.svelte';
  import { admin, adminFetch, messageOf } from './store.svelte';

  type Mode = 'book' | 'away' | 'edit' | 'cancel';
  interface Verdict {
    date: string;
    ok: boolean;
    code?: string;
    reason?: string;
    remove?: Array<{ startHour: number; endHour: number }>;
    keep?: Array<{ startHour: number; endHour: number }>;
  }
  interface ListedBooking {
    id: string;
    date: string;
    seat: number;
    startHour: number;
    endHour: number;
    isGuest: boolean;
    guestName: string | null;
  }
  interface Answer {
    days?: Verdict[];
    bookings?: ListedBooking[];
    message?: string;
  }
  interface Call {
    method: 'POST' | 'PATCH';
    path: string;
    body: Record<string, unknown>;
  }

  let {
    person,
    mode,
    date: startDate = '',
    scope: startScope = 'day',
    editing = null,
    onclose,
    ondone
  }: {
    person: AdminPerson;
    mode: Mode;
    date?: string;
    scope?: 'day' | 'week';
    editing?: BookingView | null;
    onclose: () => void;
    ondone: (message: string) => void | Promise<void>;
  } = $props();

  const data = $derived(admin.data!);
  const SEATS = Array.from({ length: 10 }, (_, index) => index + 1);
  const weeks = $derived(bookableWeeks(data.today));

  let scope = $state<'day' | 'week'>('day');
  let week = $state('');
  let date = $state('');
  let startHour = $state(9);
  let endHour = $state(13);
  let seat = $state<number | null>(null);
  let guest = $state(false);
  let guestName = $state('');
  let clearing = $state(false);

  let preview = $state<Answer | null>(null);
  let previewError = $state('');
  let busy = $state(false);
  let error = $state('');

  function firstOpenDate(forWeek: string): string {
    return weekdaysOfWeek(forWeek).find((day) => day >= data.today && closedOn(day) === '') ?? forWeek;
  }

  // First values: the day that was tapped, else today (on a weekend or a holiday, the next open day) and its week.
  untrack(() => {
    scope = mode === 'edit' || mode === 'cancel' ? 'day' : startScope;
    if (editing) {
      date = editing.date;
      week = startOfWeek(editing.date);
      startHour = editing.startHour;
      endHour = editing.endHour;
      seat = editing.seat;
      guest = editing.isGuest;
      guestName = editing.guestName ?? '';
    } else {
      const first = startDate || (weekdaysOfWeek(startOfWeek(data.today)).includes(data.today) ? data.today : bookableWeeks(data.today)[1]);
      date = first;
      week = startOfWeek(first);
      // A freed fixed seat is mostly a full day, a booking mostly a morning or an afternoon.
      if (mode === 'away') {
        startHour = 7;
        endHour = 19;
      }
    }
  });

  const owner = $derived(person.fixedSeat !== null);

  function pickWeek(next: string): void {
    week = next;
    if (!weekdaysOfWeek(next).includes(date)) date = firstOpenDate(next);
  }

  function pickStart(value: number): void {
    startHour = value;
    if (endHour <= value) endHour = Math.min(value + 1, 19);
  }

  function pickEnd(value: number): void {
    endHour = value;
    if (startHour >= value) startHour = Math.max(value - 1, 7);
  }

  function preset(start: number, end: number): void {
    startHour = start;
    endHour = end;
  }

  function closedOn(day: string): string {
    return data.closedDays.find((entry) => entry.date === day)?.label ?? '';
  }

  // The room as the rules see it: bookings, owners' released hours, closed days.
  const room = $derived.by((): RoomState => ({
    people: data.people,
    bookings: data.bookings.filter((booking) => booking.id !== editing?.id),
    away: data.releases.flatMap((range) =>
      hoursInRange(range.startHour, range.endHour).map((hour) => ({
        personId: range.personId,
        date: range.date,
        hour
      }))
    ),
    closedDays: data.closedDays.map((entry) => ({ date: entry.date, label: entry.label }))
  }));

  /** Why this seat cannot be booked on the chosen day, or ''. Only for one day: a week is judged by the preview. */
  function seatProblem(number: number): string {
    if ((mode !== 'book' && mode !== 'edit') || scope !== 'day' || !date) return '';
    if (startHour >= endHour) return '';
    const result = canBook(room, person.id, date, number, startHour, endHour, data.today, {
      nowHour: hourInRome(),
      guest,
      guestName
    });
    return result.ok ? '' : result.reason;
  }

  const chosenProblem = $derived(seat === null ? '' : seatProblem(seat));

  /** The request the form stands for, or null while it is not complete. */
  function describe(): Call | null {
    if (startHour >= endHour && mode !== 'cancel') return null;
    if (mode === 'edit') {
      if (!editing || seat === null) return null;
      return {
        method: 'PATCH',
        path: `/api/admin/bookings/${encodeURIComponent(editing.id)}`,
        body: { seat, startHour, endHour }
      };
    }
    const when = scope === 'week' ? { start: week } : { date };
    const suffix = scope === 'week' ? '/week' : '';
    if (mode === 'book') {
      if (seat === null) return null;
      return {
        method: 'POST',
        path: `/api/admin/bookings${suffix}`,
        body: { personId: person.id, ...when, seat, startHour, endHour, guest, guestName: guest ? guestName : null }
      };
    }
    if (mode === 'away') {
      return {
        method: 'POST',
        path: `/api/admin/away${suffix}`,
        body: { personId: person.id, ...when, startHour, endHour, away: !clearing }
      };
    }
    return { method: 'POST', path: '/api/admin/bookings/cancel-week', body: { personId: person.id, start: week } };
  }

  function send(request: Call, dryRun: boolean): Promise<Answer> {
    return adminFetch<Answer>(request.path, {
      method: request.method,
      json: dryRun ? { ...request.body, dryRun: true } : request.body
    });
  }

  // Dry run while the form changes.
  let previewSeq = 0;
  $effect(() => {
    const request = describe();
    // Read what the request does not carry but the preview depends on.
    void [mode, scope, week, date, guest, clearing];
    if (!request) {
      preview = null;
      previewError = '';
      return;
    }
    const mine = ++previewSeq;
    const timer = setTimeout(() => {
      void send(request, true)
        .then((answer) => {
          if (mine !== previewSeq) return;
          preview = answer;
          previewError = '';
        })
        .catch((caught: Error & Answer) => {
          if (mine !== previewSeq) return;
          preview = caught.days ? { days: caught.days } : null;
          previewError = caught.message;
        });
    }, 220);
    return () => clearTimeout(timer);
  });

  const okDays = $derived((preview?.days ?? []).filter((day) => day.ok));
  const hasConflict = $derived((preview?.days ?? []).some((day) => !day.ok));

  const title = $derived(
    mode === 'edit'
      ? `Move ${person.name}'s booking`
      : mode === 'book'
        ? `Book a seat for ${person.name}`
        : mode === 'away'
          ? `Away hours for ${person.name}`
          : `Cancel a week for ${person.name}`
  );

  const submitLabel = $derived.by((): string => {
    const count = okDays.length;
    const days = `${count} day${count === 1 ? '' : 's'}`;
    if (mode === 'edit') return 'Save changes';
    if (mode === 'book') {
      if (scope === 'week') return count > 0 ? `Book ${days}` : 'Nothing to book';
      return seat === null ? 'Choose a seat' : `Book seat ${seat}`;
    }
    if (mode === 'away') {
      const verb = clearing ? 'Clear away' : 'Mark away';
      if (scope === 'week') return count > 0 ? `${verb}: ${days}` : `Nothing to ${clearing ? 'clear' : 'mark'}`;
      return verb;
    }
    const total = preview?.bookings?.length ?? 0;
    return total > 0 ? `Cancel ${total} booking${total === 1 ? '' : 's'}` : 'Nothing to cancel';
  });

  const canSubmit = $derived(!busy && preview !== null && okDays.length > 0 && describe() !== null);

  async function submit(): Promise<void> {
    const request = describe();
    if (!request || !canSubmit) return;
    if (mode === 'cancel') {
      const total = preview?.bookings?.length ?? 0;
      const yes = await admin.ask({
        title: `Cancel ${total} booking${total === 1 ? '' : 's'}?`,
        body: `${person.name} loses ${total === 1 ? 'the booking' : 'all bookings'} of the week ${weekRange(week)}. The seats become free for everyone.`,
        confirm: `Cancel ${total === 1 ? 'the booking' : 'the week'}`,
        danger: true
      });
      if (!yes) return;
    }
    busy = true;
    error = '';
    try {
      await send(request, false);
      const name = person.name;
      const done =
        mode === 'edit'
          ? 'Booking changed.'
          : mode === 'book'
            ? `Booked for ${name}.`
            : mode === 'away'
              ? clearing
                ? `Away hours cleared for ${name}.`
                : `${name} marked away.`
              : `Week cancelled for ${name}.`;
      await ondone(done);
      onclose();
    } catch (caught) {
      error = messageOf(caught);
      const days = (caught as Answer).days;
      if (days) preview = { days };
    } finally {
      busy = false;
    }
  }

  async function cancelEdited(): Promise<void> {
    if (!editing) return;
    const label = `seat ${editing.seat} on ${mediumDate(editing.date)}, ${formatHourRange(editing.startHour, editing.endHour)}`;
    const yes = await admin.ask({
      title: 'Cancel this booking?',
      body: `${person.name}, ${label}. The seat becomes free for everyone.`,
      confirm: 'Cancel booking',
      danger: true
    });
    if (!yes) return;
    busy = true;
    error = '';
    try {
      await adminFetch(`/api/admin/bookings/${encodeURIComponent(editing.id)}`, { method: 'DELETE' });
      await ondone('Booking cancelled.');
      onclose();
    } catch (caught) {
      error = messageOf(caught);
    } finally {
      busy = false;
    }
  }

  function verdictNote(day: Verdict): string {
    if (!day.ok) return day.reason ?? 'Not allowed.';
    if (mode === 'away' && clearing && day.remove) {
      const cleared = day.remove.map((range) => formatHourRange(range.startHour, range.endHour)).join(', ');
      const kept = (day.keep ?? []).map((range) => formatHourRange(range.startHour, range.endHour)).join(', ');
      return kept ? `Clears ${cleared}. Stays away (booked): ${kept}.` : `Clears ${cleared}.`;
    }
    if (mode === 'away') return `Away ${formatHourRange(startHour, endHour)}.`;
    if (mode === 'cancel') {
      const items = (preview?.bookings ?? []).filter((entry) => entry.date === day.date);
      return items
        .map((entry) => `Seat ${entry.seat}, ${formatHourRange(entry.startHour, entry.endHour)}${entry.isGuest ? ' (guest)' : ''}`)
        .join('; ');
    }
    return mode === 'edit' ? 'This change is allowed.' : `Seat ${seat} is free ${formatHourRange(startHour, endHour)}.`;
  }
</script>

<Sheet {title} {onclose}>
  {#if mode === 'edit' && editing}
    <p class="as-context">
      <strong>{mediumDate(editing.date)}</strong>, seat {editing.seat}, {formatHourRange(editing.startHour, editing.endHour)}{editing.isGuest
        ? `, guest${editing.guestName ? `: ${editing.guestName}` : ''}`
        : ''}
    </p>
  {:else}
    {#if mode === 'book' || mode === 'away'}
      <div class="adm-seg as-scope" role="group" aria-label="One day or the whole week">
        <button type="button" aria-pressed={scope === 'day'} onclick={() => (scope = 'day')}>One day</button>
        <button type="button" aria-pressed={scope === 'week'} onclick={() => (scope = 'week')}>Whole week</button>
      </div>
    {/if}

    <p class="as-label" id="as-week-label">Week</p>
    <div class="adm-chips as-weeks" role="group" aria-labelledby="as-week-label">
      {#each weeks as monday (monday)}
        <button type="button" class="adm-chip" aria-pressed={week === monday} onclick={() => pickWeek(monday)}>
          {weekRange(monday)}
        </button>
      {/each}
    </div>

    {#if scope === 'day' && mode !== 'cancel'}
      <p class="as-label" id="as-day-label">Day</p>
      <div class="adm-chips as-days" role="group" aria-labelledby="as-day-label">
        {#each weekdaysOfWeek(week) as day (day)}
          {@const closed = closedOn(day)}
          <button
            type="button"
            class="adm-chip"
            aria-pressed={date === day}
            disabled={day < data.today || closed !== ''}
            title={closed ? `Closed: ${closed}` : day < data.today ? 'Past' : ''}
            onclick={() => (date = day)}>{mediumDate(day)}</button
          >
        {/each}
      </div>
    {/if}
  {/if}

  {#if mode !== 'cancel'}
    <p class="as-label">Hours</p>
    <div class="as-hours">
      <label class="field">
        <span class="visually-hidden">From</span>
        <select value={startHour} onchange={(event) => pickStart(Number(event.currentTarget.value))} disabled={busy} aria-label="From">
          {#each HOURS as hour (hour)}
            <option value={hour}>{formatHour(hour)}</option>
          {/each}
        </select>
      </label>
      <span class="as-to" aria-hidden="true">to</span>
      <label class="field">
        <span class="visually-hidden">To</span>
        <select value={endHour} onchange={(event) => pickEnd(Number(event.currentTarget.value))} disabled={busy} aria-label="To">
          {#each HOURS as hour (hour)}
            <option value={hour + 1}>{formatHour(hour + 1)}</option>
          {/each}
        </select>
      </label>
    </div>
    <div class="adm-chips as-presets" role="group" aria-label="Quick hours">
      <button type="button" class="adm-chip" aria-pressed={startHour === 7 && endHour === 19} onclick={() => preset(7, 19)}>Full day</button>
      <button type="button" class="adm-chip" aria-pressed={startHour === 7 && endHour === 13} onclick={() => preset(7, 13)}>Morning</button>
      <button type="button" class="adm-chip" aria-pressed={startHour === 13 && endHour === 19} onclick={() => preset(13, 19)}>Afternoon</button>
    </div>
  {/if}

  {#if mode === 'book' || mode === 'edit'}
    <p class="as-label" id="as-seat-label">Seat</p>
    <div class="as-seats" role="group" aria-labelledby="as-seat-label">
      {#each SEATS as number (number)}
        {@const problem = seatProblem(number)}
        <button
          type="button"
          class="adm-chip as-seat"
          class:blocked={problem !== ''}
          aria-pressed={seat === number}
          title={problem || `Seat ${number}`}
          onclick={() => (seat = number)}>{number}</button
        >
      {/each}
    </div>
    {#if chosenProblem}
      <p class="as-hint bad">Seat {seat}: {chosenProblem}</p>
    {:else if scope === 'day'}
      <p class="as-hint">Dashed seats are not free for these hours.</p>
    {/if}
    {#if mode === 'book'}
      <label class="as-check">
        <input type="checkbox" bind:checked={guest} disabled={busy} />
        <span>This is a guest of {person.name}</span>
      </label>
      {#if guest}
        <label class="field as-guest">
          <span>Guest name (optional)</span>
          <input type="text" bind:value={guestName} maxlength="24" autocomplete="off" disabled={busy} />
        </label>
      {/if}
    {/if}
  {/if}

  {#if mode === 'away'}
    {#if !owner}
      <p class="adm-note warn">{person.name} has no fixed seat, so there is nothing to free.</p>
    {/if}
    <div class="adm-seg as-scope" role="group" aria-label="Mark away or clear away">
      <button type="button" aria-pressed={!clearing} onclick={() => (clearing = false)}>Mark away</button>
      <button type="button" aria-pressed={clearing} onclick={() => (clearing = true)}>Clear away</button>
    </div>
  {/if}

  <div class="as-preview" aria-live="polite">
    {#if preview?.days && preview.days.length > 0}
      <ul class="as-verdicts">
        {#each preview.days as day (day.date)}
          <li class="as-verdict" class:no={!day.ok}>
            <span class="as-mark" aria-hidden="true">{day.ok ? '✓' : '✕'}</span>
            <span class="as-date">{mediumDate(day.date)}</span>
            <span class="as-why">{verdictNote(day)}</span>
          </li>
        {/each}
      </ul>
      {#if hasConflict && okDays.length > 0}
        <p class="as-hint">Days marked ✕ are skipped; the others are saved together or not at all.</p>
      {/if}
    {:else if previewError}
      <p class="as-problem">{previewError}</p>
    {:else}
      <p class="as-hint">Fill in the form to see what would happen. Nothing is saved until you press the button.</p>
    {/if}
  </div>

  {#if error}
    <p class="notice notice-error" role="alert">{error}</p>
  {/if}

  {#snippet footer()}
    <button class="button" type="button" disabled={!canSubmit} onclick={() => void submit()}>
      {busy ? 'Saving…' : submitLabel}
    </button>
    {#if mode === 'edit'}
      <button class="button button-danger" type="button" disabled={busy} onclick={() => void cancelEdited()}>
        Cancel this booking
      </button>
    {/if}
  {/snippet}
</Sheet>

<style>
  .as-context {
    margin: 4px 0 0;
    font-size: 14px;
    line-height: 20px;
  }

  .as-scope {
    margin: 4px 0 4px;
  }

  .as-label {
    margin: 16px 0 6px;
    color: var(--muted);
    font-size: 13px;
    font-weight: 600;
    line-height: 18px;
  }

  .as-weeks,
  .as-days {
    display: grid;
    gap: 8px;
  }

  .as-weeks {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .as-days {
    grid-template-columns: repeat(auto-fit, minmax(104px, 1fr));
  }

  .as-weeks :global(.adm-chip),
  .as-days :global(.adm-chip) {
    padding: 0 8px;
    white-space: nowrap;
  }

  @media (min-width: 720px) {
    .as-weeks {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }

  .as-hours {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .as-hours :global(.field) {
    min-width: 0;
    flex: 1 1 0;
  }

  .as-hours :global(select) {
    width: 100%;
  }

  .as-to {
    color: var(--muted);
    font-size: 14px;
  }

  .as-presets {
    margin-top: 8px;
  }

  .as-seats {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 8px;
  }

  .as-seat {
    padding: 0;
    font-variant-numeric: tabular-nums;
  }

  .as-seat.blocked:not([aria-pressed='true']) {
    background: var(--surface-2);
    border-style: dashed;
    color: var(--muted);
  }

  .as-hint {
    margin: 8px 0 0;
    color: var(--muted);
    font-size: 13px;
    line-height: 18px;
  }

  .as-hint.bad {
    color: var(--danger);
  }

  .as-check {
    display: flex;
    min-height: 44px;
    align-items: center;
    gap: 10px;
    margin-top: 8px;
    font-size: 14px;
  }

  .as-check input {
    width: 20px;
    height: 20px;
  }

  .as-guest {
    margin-top: 4px;
  }

  .as-preview {
    margin: 16px 0 4px;
    padding: 10px 12px;
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 10px;
  }

  .as-preview .as-hint {
    margin: 0;
  }

  .as-verdicts {
    display: grid;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .as-verdict {
    display: grid;
    grid-template-columns: 20px auto minmax(0, 1fr);
    align-items: baseline;
    gap: 2px 8px;
    font-size: 14px;
    line-height: 20px;
  }

  .as-mark {
    color: var(--success);
    font-weight: 700;
  }

  .as-verdict.no .as-mark,
  .as-verdict.no .as-why {
    color: var(--danger);
  }

  .as-date {
    font-weight: 600;
    white-space: nowrap;
  }

  .as-why {
    min-width: 0;
    color: var(--muted);
  }

  .as-problem {
    margin: 0;
    color: var(--danger);
    font-size: 14px;
    line-height: 20px;
  }

  .as-verdicts + .as-hint {
    margin-top: 8px;
  }
</style>
