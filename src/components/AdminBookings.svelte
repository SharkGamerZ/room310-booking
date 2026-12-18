<script lang="ts">
  /**
   * Admin section "Bookings and away hours": book, edit and cancel seats, and set or clear away hours of the
   * fixed seats, for any person, for one day or a whole week. Lives in the admin chunk only.
   *
   * Every answer comes from the worker (worker/admin-bookings.ts): the same rules as the normal flow. The page asks
   * for a dry run while the form changes and lists every day with its conflict; saving writes nothing the
   * preview did not show as allowed. The seat chips use the same rules.ts to dim seats that cannot be booked.
   */
  import { untrack } from 'svelte';
  import type { AdminData, BookingView } from '../lib/api';
  import { mediumDate, weekRange } from '../lib/dates';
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
  } from '../../worker/rules';

  type Mode = 'book' | 'away' | 'cancel' | 'edit';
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

  let {
    data,
    editing = null,
    onchanged,
    onclose
  }: {
    data: AdminData;
    editing?: BookingView | null;
    onchanged: (message: string) => void | Promise<void>;
    onclose: () => void;
  } = $props();

  const SEATS = Array.from({ length: 10 }, (_, index) => index + 1);
  const START_HOURS = HOURS;
  const MODES: Array<{ key: Exclude<Mode, 'edit'>; label: string }> = [
    { key: 'book', label: 'Book a seat' },
    { key: 'away', label: 'Away hours' },
    { key: 'cancel', label: 'Cancel a week' }
  ];

  const weeks = $derived(bookableWeeks(data.today));

  function firstOpenDate(week: string): string {
    return weekdaysOfWeek(week).find((day) => day >= data.today) ?? week;
  }

  let mode = $state<Mode>('book');
  let personId = $state('');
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
  let panel = $state<HTMLElement | null>(null);

  // First values: today (on a weekend, next Monday) and its week.
  untrack(() => {
    const first = weekdaysOfWeek(startOfWeek(data.today)).includes(data.today)
      ? data.today
      : bookableWeeks(data.today)[1];
    date = first;
    week = startOfWeek(first);
  });

  const owners = $derived(data.people.filter((person) => person.fixedSeat !== null));
  const choosable = $derived(mode === 'away' ? owners : data.people);
  const person = $derived(data.people.find((entry) => entry.id === personId) ?? null);

  // Keep the person valid for the mode: away needs a fixed seat.
  $effect(() => {
    if (mode === 'edit') return;
    if (!choosable.some((entry) => entry.id === personId)) personId = choosable[0]?.id ?? '';
  });

  // Opening the editor from the bookings table.
  $effect(() => {
    const target = editing;
    untrack(() => {
      if (!target) {
        if (mode === 'edit') mode = 'book';
        return;
      }
      mode = 'edit';
      personId = target.personId;
      scope = 'day';
      date = target.date;
      week = startOfWeek(target.date);
      startHour = target.startHour;
      endHour = target.endHour;
      seat = target.seat;
      guest = target.isGuest;
      guestName = target.guestName ?? '';
      error = '';
      panel?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  function pickMode(next: Exclude<Mode, 'edit'>): void {
    if (editing) onclose();
    mode = next;
    error = '';
    // A freed fixed seat is mostly a full day.
    if (next === 'away') preset(7, 19);
  }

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
    if ((mode !== 'book' && mode !== 'edit') || scope !== 'day' || !personId || !date) return '';
    if (startHour >= endHour) return '';
    const result = canBook(room, personId, date, number, startHour, endHour, data.today, {
      nowHour: hourInRome(),
      guest,
      guestName
    });
    return result.ok ? '' : result.reason;
  }

  interface Call {
    method: 'POST' | 'PATCH';
    path: string;
    body: Record<string, unknown>;
  }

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
    if (!personId) return null;
    const when = scope === 'week' ? { start: week } : { date };
    const suffix = scope === 'week' ? '/week' : '';
    if (mode === 'book') {
      if (seat === null) return null;
      return {
        method: 'POST',
        path: `/api/admin/bookings${suffix}`,
        body: { personId, ...when, seat, startHour, endHour, guest, guestName: guest ? guestName : null }
      };
    }
    if (mode === 'away') {
      return {
        method: 'POST',
        path: `/api/admin/away${suffix}`,
        body: { personId, ...when, startHour, endHour, away: !clearing }
      };
    }
    return { method: 'POST', path: '/api/admin/bookings/cancel-week', body: { personId, start: week } };
  }

  async function send(request: Call, dryRun: boolean): Promise<Answer> {
    const response = await fetch(request.path, {
      method: request.method,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dryRun ? { ...request.body, dryRun: true } : request.body)
    });
    const body = (await response.json().catch(() => ({}))) as Answer & { message?: string };
    if (response.status === 401) throw Object.assign(new Error('The admin session ended. Unlock the admin page again.'), body);
    if (!response.ok) throw Object.assign(new Error(body.message ?? `Request failed (${response.status}).`), body);
    return body;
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

  const submitLabel = $derived.by((): string => {
    const count = okDays.length;
    const days = `${count} day${count === 1 ? '' : 's'}`;
    const who = person?.name ?? '';
    if (mode === 'edit') return 'Save changes';
    if (mode === 'book') {
      if (scope === 'week') return count > 0 ? `Book ${days} for ${who}` : 'Nothing to book';
      return seat === null ? 'Choose a seat' : `Book seat ${seat} for ${who}`;
    }
    if (mode === 'away') {
      const verb = clearing ? 'Clear away' : 'Mark away';
      if (scope === 'week') return count > 0 ? `${verb}: ${days}` : `Nothing to ${clearing ? 'clear' : 'mark'}`;
      return `${verb} for ${who}`;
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
      if (!window.confirm(`Cancel ${total} booking${total === 1 ? '' : 's'} of ${person?.name ?? 'this person'} for the week of ${weekRange(week)}?`)) return;
    }
    busy = true;
    error = '';
    try {
      await send(request, false);
      const name = person?.name ?? 'the person';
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
      await onchanged(done);
      if (mode === 'edit') onclose();
      else seat = null;
    } catch (caught) {
      error = caught instanceof Error ? caught.message : 'Something went wrong.';
      const days = (caught as Answer).days;
      if (days) preview = { days };
    } finally {
      busy = false;
    }
  }

  async function cancelEdited(): Promise<void> {
    if (!editing) return;
    const label = `${editing.name}, seat ${editing.seat} on ${mediumDate(editing.date)} (${formatHourRange(editing.startHour, editing.endHour)})`;
    if (!window.confirm(`Cancel the booking of ${label}?`)) return;
    busy = true;
    error = '';
    try {
      const response = await fetch(`/api/admin/bookings/${encodeURIComponent(editing.id)}`, {
        method: 'DELETE',
        credentials: 'same-origin'
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { message?: string };
        throw new Error(body.message ?? `Request failed (${response.status}).`);
      }
      await onchanged('Booking cancelled.');
      onclose();
    } catch (caught) {
      error = caught instanceof Error ? caught.message : 'Something went wrong.';
    } finally {
      busy = false;
    }
  }

  // Away hours that are already set for the chosen person: clear each with one tap.
  const personAway = $derived(
    mode === 'away' ? data.releases.filter((range) => range.personId === personId && range.date >= data.today) : []
  );

  async function clearRange(range: { date: string; startHour: number; endHour: number }): Promise<void> {
    if (busy || !personId) return;
    busy = true;
    error = '';
    try {
      await send(
        {
          method: 'POST',
          path: '/api/admin/away',
          body: { personId, date: range.date, startHour: range.startHour, endHour: range.endHour, away: false }
        },
        false
      );
      await onchanged(`Away hours cleared for ${person?.name ?? 'the person'}.`);
    } catch (caught) {
      error = caught instanceof Error ? caught.message : 'Something went wrong.';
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

<section class="panel admin-section ab" bind:this={panel} id="admin-manage" aria-labelledby="admin-manage-title">
  <div class="ab-head">
    <h2 id="admin-manage-title">Bookings and away hours</h2>
    <p class="ab-copy">
      Book, change or cancel seats for anyone, and free or take back the fixed seats, for one day or a whole
      week. The same rules as the main page apply: a conflict is shown, never overridden. Everything is logged
      as done by admin.
    </p>
  </div>

  <div class="ab-tabs" role="tablist" aria-label="What to do">
    {#each MODES as item (item.key)}
      <button
        type="button"
        role="tab"
        class="ab-tab"
        aria-selected={mode === item.key}
        onclick={() => pickMode(item.key)}>{item.label}</button
      >
    {/each}
    {#if editing}
      <button type="button" role="tab" class="ab-tab" aria-selected="true">Edit booking</button>
    {/if}
  </div>

  {#if mode === 'edit' && editing}
    <p class="ab-editing">
      Editing <strong>{editing.name}</strong>{editing.isGuest ? ` (guest${editing.guestName ? `: ${editing.guestName}` : ''})` : ''},
      {mediumDate(editing.date)}, seat {editing.seat}, {formatHourRange(editing.startHour, editing.endHour)}
    </p>
  {:else}
    <label class="field ab-person">
      <span>{mode === 'away' ? 'Fixed-seat owner' : 'Person'}</span>
      <select bind:value={personId} disabled={busy}>
        {#each choosable as entry (entry.id)}
          <option value={entry.id}>{entry.name}{entry.fixedSeat !== null ? ` (seat ${entry.fixedSeat})` : ''}</option>
        {/each}
      </select>
    </label>

    {#if mode !== 'cancel'}
      <div class="ab-group" role="group" aria-label="One day or the whole week">
        <button type="button" class="ab-chip" aria-pressed={scope === 'day'} onclick={() => (scope = 'day')}>One day</button>
        <button type="button" class="ab-chip" aria-pressed={scope === 'week'} onclick={() => (scope = 'week')}>Whole week</button>
      </div>
    {/if}

    <div class="ab-label" id="ab-week-label">Week</div>
    <div class="ab-group ab-weeks" role="group" aria-labelledby="ab-week-label">
      {#each weeks as monday (monday)}
        <button type="button" class="ab-chip" aria-pressed={week === monday} onclick={() => pickWeek(monday)}>
          {weekRange(monday)}
        </button>
      {/each}
    </div>

    {#if scope === 'day' && mode !== 'cancel'}
      <div class="ab-label" id="ab-day-label">Day</div>
      <div class="ab-group ab-days" role="group" aria-labelledby="ab-day-label">
        {#each weekdaysOfWeek(week) as day (day)}
          {@const closed = closedOn(day)}
          <button
            type="button"
            class="ab-chip"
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
    <div class="ab-label">Hours</div>
    <div class="ab-hours">
      <label class="field">
        <span class="ab-sr">From</span>
        <select value={startHour} onchange={(event) => pickStart(Number(event.currentTarget.value))} disabled={busy} aria-label="From">
          {#each START_HOURS as hour (hour)}
            <option value={hour}>{formatHour(hour)}</option>
          {/each}
        </select>
      </label>
      <span class="ab-to" aria-hidden="true">to</span>
      <label class="field">
        <span class="ab-sr">To</span>
        <select value={endHour} onchange={(event) => pickEnd(Number(event.currentTarget.value))} disabled={busy} aria-label="To">
          {#each START_HOURS as hour (hour)}
            <option value={hour + 1}>{formatHour(hour + 1)}</option>
          {/each}
        </select>
      </label>
    </div>
    <div class="ab-group ab-presets" role="group" aria-label="Quick hours">
      <button type="button" class="ab-chip" aria-pressed={startHour === 7 && endHour === 19} onclick={() => preset(7, 19)}>Full day</button>
      <button type="button" class="ab-chip" aria-pressed={startHour === 7 && endHour === 13} onclick={() => preset(7, 13)}>Morning</button>
      <button type="button" class="ab-chip" aria-pressed={startHour === 13 && endHour === 19} onclick={() => preset(13, 19)}>Afternoon</button>
    </div>
  {/if}

  {#if mode === 'book' || mode === 'edit'}
    <div class="ab-label" id="ab-seat-label">Seat</div>
    <div class="ab-seats" role="group" aria-labelledby="ab-seat-label">
      {#each SEATS as number (number)}
        {@const problem = seatProblem(number)}
        <button
          type="button"
          class="ab-chip ab-seat"
          class:ab-blocked={problem !== ''}
          aria-pressed={seat === number}
          title={problem || `Seat ${number}`}
          onclick={() => (seat = number)}>{number}</button
        >
      {/each}
    </div>
    {#if mode === 'book'}
      <label class="ab-check">
        <input type="checkbox" bind:checked={guest} disabled={busy} />
        <span>This is a guest of {person?.name ?? 'the person'}</span>
      </label>
      {#if guest}
        <label class="field ab-guest">
          <span>Guest name (optional)</span>
          <input type="text" bind:value={guestName} maxlength="24" autocomplete="off" disabled={busy} />
        </label>
      {/if}
    {/if}
  {/if}

  {#if mode === 'away'}
    <div class="ab-group ab-toggle" role="group" aria-label="Mark away or clear away">
      <button type="button" class="ab-chip" aria-pressed={!clearing} onclick={() => (clearing = false)}>Mark away</button>
      <button type="button" class="ab-chip" aria-pressed={clearing} onclick={() => (clearing = true)}>Clear away</button>
    </div>
  {/if}

  <div class="ab-preview" aria-live="polite">
    {#if preview?.days && preview.days.length > 0}
      <ul class="ab-days-list">
        {#each preview.days as day (day.date)}
          <li class="ab-verdict" class:ab-no={!day.ok}>
            <span class="ab-mark" aria-hidden="true">{day.ok ? '✓' : '✕'}</span>
            <span class="ab-date">{mediumDate(day.date)}</span>
            <span class="ab-why">{verdictNote(day)}</span>
          </li>
        {/each}
      </ul>
      {#if hasConflict && okDays.length > 0}
        <p class="ab-hint">Days marked ✕ are skipped; the others are saved together or not at all.</p>
      {/if}
    {:else if previewError}
      <p class="ab-problem">{previewError}</p>
    {:else}
      <p class="ab-hint">Fill in the form to see what would happen. Nothing is saved until you press the button.</p>
    {/if}
  </div>

  {#if error}
    <p class="notice notice-error" role="alert">{error}</p>
  {/if}

  <div class="ab-actions">
    <button class="button button-wide" type="button" disabled={!canSubmit} onclick={() => void submit()}>
      {busy ? 'Saving…' : submitLabel}
    </button>
    {#if mode === 'edit'}
      <button class="button button-secondary" type="button" disabled={busy} onclick={() => void cancelEdited()}>
        Cancel this booking
      </button>
      <button class="button button-secondary" type="button" disabled={busy} onclick={onclose}>Close</button>
    {/if}
  </div>

  {#if mode === 'away'}
    <div class="ab-ahead">
      <h3>Away hours ahead{person ? ` for ${person.name}` : ''}</h3>
      {#if personAway.length === 0}
        <p class="ab-hint">None. The seat is theirs every day.</p>
      {:else}
        <ul class="ab-ahead-list">
          {#each personAway as range (`${range.date}-${range.startHour}`)}
            <li>
              <span><strong>{mediumDate(range.date)}</strong> {formatHourRange(range.startHour, range.endHour)}</span>
              <button class="button button-tiny button-secondary" type="button" disabled={busy} onclick={() => void clearRange(range)}>Clear</button>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}
</section>

<style>
  .ab {
    min-width: 0;
    margin: 0;
    padding: 16px;
  }
  .ab-head h2 {
    margin: 0 0 2px;
  }
  .ab-copy,
  .ab-hint,
  .ab-editing {
    max-width: 72ch;
    margin: 0 0 12px;
    color: var(--muted);
    font-size: 14px;
    line-height: 20px;
  }
  .ab-editing {
    color: var(--ink);
  }
  .ab-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0 0 16px;
    padding: 4px;
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 12px;
  }
  .ab-tab {
    flex: 1 1 auto;
    min-height: 44px;
    padding: 0 12px;
    background: transparent;
    border: 0;
    border-radius: 9px;
    color: var(--ink);
    font: inherit;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }
  .ab-tab[aria-selected='true'] {
    background: var(--accent);
    color: var(--on-accent);
  }
  .ab-person {
    margin-bottom: 12px;
  }
  .ab-person select,
  .ab-guest input {
    width: 100%;
  }
  .ab-label {
    margin: 12px 0 6px;
    color: var(--muted);
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .ab-group {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .ab-chip {
    min-width: 48px;
    min-height: 44px;
    padding: 0 14px;
    background: var(--surface);
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    color: var(--ink);
    font: inherit;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }
  .ab-chip[aria-pressed='true'] {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent);
  }
  .ab-chip:disabled {
    background: var(--surface-2);
    border-color: var(--line);
    color: var(--muted);
    text-decoration: line-through;
    cursor: not-allowed;
  }
  .ab-chip:focus-visible,
  .ab-tab:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }
  .ab-days .ab-chip {
    flex: 1 1 88px;
  }
  .ab-weeks .ab-chip {
    flex: 1 1 110px;
  }
  .ab-presets {
    margin-top: 8px;
  }
  .ab-toggle {
    margin-top: 16px;
  }
  .ab-hours {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .ab-hours .field {
    flex: 1 1 0;
    min-width: 0;
  }
  .ab-hours select {
    width: 100%;
  }
  .ab-to {
    color: var(--muted);
    font-size: 14px;
  }
  .ab-sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .ab-seats {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 8px;
  }
  .ab-seat {
    padding: 0;
    font-variant-numeric: tabular-nums;
  }
  .ab-blocked:not([aria-pressed='true']) {
    background: var(--surface-2);
    border-style: dashed;
    border-color: var(--line-strong);
    color: var(--muted);
  }
  .ab-check {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    margin-top: 8px;
    font-size: 14px;
  }
  .ab-check input {
    width: 20px;
    height: 20px;
  }
  .ab-guest {
    margin-top: 4px;
  }
  .ab-preview {
    margin: 16px 0 12px;
    padding: 10px 12px;
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 10px;
  }
  .ab-preview .ab-hint,
  .ab-problem {
    margin: 0;
  }
  .ab-problem {
    color: var(--danger);
    font-size: 14px;
    line-height: 20px;
  }
  .ab-days-list {
    display: grid;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ab-verdict {
    display: grid;
    grid-template-columns: 20px auto minmax(0, 1fr);
    align-items: baseline;
    gap: 2px 8px;
    font-size: 14px;
    line-height: 20px;
  }
  .ab-mark {
    color: var(--success);
    font-weight: 700;
  }
  .ab-no .ab-mark,
  .ab-no .ab-why {
    color: var(--danger);
  }
  .ab-date {
    font-weight: 600;
    white-space: nowrap;
  }
  .ab-why {
    min-width: 0;
    color: var(--muted);
  }
  .ab-preview .ab-hint {
    margin-top: 8px;
    font-size: 13px;
  }
  .ab-actions {
    display: grid;
    gap: 8px;
  }
  .ab-ahead {
    margin-top: 20px;
    padding-top: 12px;
    border-top: 1px solid var(--line);
  }
  .ab-ahead h3 {
    margin: 0 0 8px;
    font-size: 14px;
  }
  .ab-ahead-list {
    display: grid;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ab-ahead-list li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 14px;
  }
  @media (min-width: 720px) {
    .ab-actions {
      grid-template-columns: minmax(0, 2fr) repeat(2, minmax(0, 1fr));
    }
    .ab-actions .button-wide:only-child {
      grid-column: 1 / -1;
      max-width: 360px;
    }
  }
</style>
