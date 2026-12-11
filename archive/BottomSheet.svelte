<script lang="ts">
  import {
    DAY_END_HOUR,
    DAY_START_HOUR,
    MORNING_END_HOUR,
    formatHour,
    type Booking,
    type HourRange,
    type Person,
    type SeatHour,
    type SeatStatus
  } from '../../worker/rules';
  import { onMount, untrack } from 'svelte';

  let {
    status,
    people,
    viewerId,
    dateLabel,
    date,
    today,
    nowHour,
    past,
    busy,
    error,
    canBookWeek,
    onClose,
    onBook,
    onBookWeek,
    onCancel,
    onAway,
    onAwayWeek,
    onUndoAway
  }: {
    status: SeatStatus;
    people: Person[];
    viewerId: string;
    dateLabel: string;
    date: string;
    today: string;
    nowHour: number;
    past: boolean;
    busy: boolean;
    error: string;
    canBookWeek: boolean;
    onClose: () => void;
    onBook: (range: HourRange, guest: boolean, guestName: string) => void;
    onBookWeek: (range: HourRange, guest: boolean, guestName: string) => void;
    onCancel: (bookingId: string) => void;
    onAway: (range: HourRange) => void;
    onAwayWeek: (range: HourRange) => void;
    onUndoAway: (range: HourRange) => void;
  } = $props();

  type Preset = 'day' | 'morning' | 'afternoon' | 'custom' | 'free';
  type FocusTarget = Element & { focus?: (options?: FocusOptions) => void };

  const initialStart = untrack(() =>
    date === today ? Math.max(DAY_START_HOUR, nowHour) : DAY_START_HOUR
  );

  let preset = $state<Preset>(initialStart > DAY_START_HOUR ? 'custom' : 'day');
  let startHour = $state(Math.min(initialStart, DAY_END_HOUR - 1));
  let endHour = $state(DAY_END_HOUR);
  let guest = $state(false);
  let guestName = $state('');

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let returnFocus: FocusTarget | null = null;

  let minStart = $derived(
    date === today ? Math.max(DAY_START_HOUR, nowHour) : DAY_START_HOUR
  );

  let isOwner = $derived(status.owner?.id === viewerId);
  let hasFree = $derived(status.freeRanges.length > 0);
  let bookableToday = $derived(date > today || (date === today && nowHour < DAY_END_HOUR));
  let startOptions = $derived(
    Array.from({ length: DAY_END_HOUR - minStart }, (_, index) => minStart + index)
  );
  let endOptions = $derived(
    Array.from(
      { length: DAY_END_HOUR - startHour },
      (_, index) => startHour + 1 + index
    )
  );
  let freeChoices = $derived(
    status.freeRanges
      .map((range) => ({
        startHour: Math.max(range.startHour, minStart),
        endHour: range.endHour
      }))
      .filter((range) => range.startHour < range.endHour)
  );

  function displayRange(nextStart: number, nextEnd: number): string {
    return `${formatHour(nextStart)}–${formatHour(nextEnd)}`;
  }

  let freeSummary = $derived(
    status.freeRanges
      .map((range) => displayRange(range.startHour, range.endHour))
      .join(', ')
  );
  let awaySummary = $derived(
    status.awayRanges
      .map((range) => displayRange(range.startHour, range.endHour))
      .join(', ')
  );

  function ownerName(booking: Booking): string {
    return people.find((person) => person.id === booking.personId)?.name ?? 'someone';
  }

  function bookingName(booking: Booking): string {
    if (booking.isGuest) {
      return `Guest of ${ownerName(booking)}`;
    }
    return ownerName(booking);
  }

  let statusText = $derived.by(() => {
    switch (status.state) {
      case 'free':
        return 'Free all day';
      case 'taken': {
        const first = status.bookings[0];
        return `Booked by ${first ? bookingName(first) : 'someone else'}`;
      }
      case 'mine':
        return 'Booked by you';
      case 'fixed':
        return `Fixed seat of ${status.owner?.name ?? 'its owner'}`;
      case 'mine-fixed':
        return 'Your fixed seat';
      case 'released':
        return status.owner?.name
          ? `${status.owner.name} is away: this fixed seat is free all day`
          : 'This fixed seat is free all day';
      case 'partial': {
        const longest = [...status.freeRanges].sort(
          (a, b) => b.endHour - b.startHour - (a.endHour - a.startHour)
        )[0];
        return longest
          ? `Partly free: ${displayRange(longest.startHour, longest.endHour)}`
          : 'Partly free';
      }
    }
  });

  function slotWho(slot: SeatHour): string {
    switch (slot.state) {
      case 'free':
        return 'Free';
      case 'mine':
      case 'mine-fixed':
        return 'Yours';
      case 'guest':
        return 'Guest';
      case 'fixed':
        return status.owner?.name ?? 'owner';
      case 'taken':
        if (!slot.booking) return 'Booked';
        if (slot.booking.isGuest) return 'Guest';
        return ownerName(slot.booking);
    }
  }

  function slotKind(slot: SeatHour): string {
    if (slot.state !== 'free') return slot.state;
    const released = status.awayRanges.some(
      (range) => slot.hour >= range.startHour && slot.hour < range.endHour
    );
    return released ? 'released' : 'free';
  }

  function slotPast(hour: number): boolean {
    return past || (date === today && hour < nowHour);
  }

  function applyRange(nextStart: number, nextEnd: number): void {
    const clampedStart = Math.max(nextStart, minStart);
    if (clampedStart >= nextEnd) return;
    startHour = clampedStart;
    endHour = nextEnd;
  }

  function selectPreset(next: Preset): void {
    preset = next;
    if (next === 'day') applyRange(DAY_START_HOUR, DAY_END_HOUR);
    if (next === 'morning') applyRange(DAY_START_HOUR, MORNING_END_HOUR);
    if (next === 'afternoon') applyRange(MORNING_END_HOUR, DAY_END_HOUR);
  }

  function selectFree(range: HourRange): void {
    preset = 'free';
    applyRange(range.startHour, range.endHour);
  }

  function startDisabled(nextStart: number, nextEnd: number): boolean {
    return Math.max(nextStart, minStart) >= nextEnd;
  }

  function onStartChange(): void {
    preset = 'custom';
    if (endHour <= startHour) {
      endHour = Math.min(DAY_END_HOUR, startHour + 1);
    }
  }

  function canCancel(booking: Booking): boolean {
    if (past) return false;
    if (booking.date === today && nowHour >= booking.endHour) return false;
    return booking.personId === viewerId;
  }

  function cancelLabel(booking: Booking): string {
    if (booking.date === today && nowHour > booking.startHour) return 'End now';
    return 'Cancel';
  }

  function focusTarget(target: FocusTarget | null): void {
    if (!target || !target.isConnected) return;
    const focus = target.focus;
    if (typeof focus === 'function') focus.call(target, { preventScroll: true });
  }

  function focusables(): HTMLElement[] {
    if (!dialogEl) return [];
    const selector =
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    return Array.from(dialogEl.querySelectorAll<HTMLElement>(selector)).filter(
      (element) => {
        if (element.getAttribute('aria-hidden') === 'true') return false;
        const style = window.getComputedStyle(element);
        return style.display !== 'none' && style.visibility !== 'hidden';
      }
    );
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Tab') return;
    const items = focusables();
    if (items.length === 0) {
      event.preventDefault();
      focusTarget(dialogEl);
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || active === dialogEl || !dialogEl?.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || active === dialogEl || !dialogEl?.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  }

  function handleCancel(event: Event): void {
    event.preventDefault();
    onClose();
  }

  function handleBackdropClick(event: MouseEvent): void {
    if (!dialogEl || event.target !== dialogEl) return;
    const rect = dialogEl.getBoundingClientRect();
    const inside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    if (!inside) onClose();
  }

  onMount(() => {
    const dialog = dialogEl;
    if (!dialog) return;

    const active = document.activeElement;
    returnFocus =
      active instanceof Element && active !== document.body
        ? (active as FocusTarget)
        : (document.querySelector<FocusTarget>(
            `g.seat[aria-label^="Seat ${status.seat}:"]`
          ) ?? null);

    const body = document.body;
    const previousOverflow = body.style.overflow;
    const previousPaddingRight = body.style.paddingRight;
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    body.style.overflow = 'hidden';
    if (scrollbar > 0) body.style.paddingRight = `${scrollbar}px`;

    if (!dialog.open) dialog.showModal();
    dialog.focus();

    return () => {
      if (dialog.open) dialog.close();
      body.style.overflow = previousOverflow;
      body.style.paddingRight = previousPaddingRight;
      const target = returnFocus;
      requestAnimationFrame(() => focusTarget(target));
    };
  });
</script>

{#snippet hourPicker(showFree: boolean)}
  <div class="preset-row" role="group" aria-label="Hour presets">
    <button
      class="preset-chip"
      class:active={preset === 'day'}
      type="button"
      disabled={busy || startDisabled(DAY_START_HOUR, DAY_END_HOUR)}
      onclick={() => selectPreset('day')}>Whole day</button
    >
    <button
      class="preset-chip"
      class:active={preset === 'morning'}
      type="button"
      disabled={busy || startDisabled(DAY_START_HOUR, MORNING_END_HOUR)}
      onclick={() => selectPreset('morning')}>Morning</button
    >
    <button
      class="preset-chip"
      class:active={preset === 'afternoon'}
      type="button"
      disabled={busy || startDisabled(MORNING_END_HOUR, DAY_END_HOUR)}
      onclick={() => selectPreset('afternoon')}>Afternoon</button
    >
    <button
      class="preset-chip"
      class:active={preset === 'custom' || preset === 'free'}
      type="button"
      disabled={busy}
      onclick={() => selectPreset('custom')}>Custom</button
    >
    {#if showFree}
      {#each freeChoices as range}
        <button
          class="preset-chip preset-free"
          class:active={preset === 'free' && startHour === range.startHour && endHour === range.endHour}
          type="button"
          disabled={busy}
          onclick={() => selectFree(range)}
        >
          Free {displayRange(range.startHour, range.endHour)}
        </button>
      {/each}
    {/if}
  </div>

  <div class="hour-fields">
    <label class="field">
      <span class="field-label">From</span>
      <select class="time-select" bind:value={startHour} onchange={onStartChange} disabled={busy}>
        {#each startOptions as hour}
          <option value={hour}>{formatHour(hour)}</option>
        {/each}
      </select>
    </label>
    <label class="field">
      <span class="field-label">To</span>
      <select
        class="time-select"
        bind:value={endHour}
        onchange={() => (preset = 'custom')}
        disabled={busy}
      >
        {#each endOptions as hour}
          <option value={hour}>{formatHour(hour)}</option>
        {/each}
      </select>
    </label>
  </div>
{/snippet}

<dialog
  bind:this={dialogEl}
  class="seat-sheet"
  tabindex="-1"
  aria-modal="true"
  aria-labelledby="seat-sheet-title"
  aria-busy={busy ? 'true' : undefined}
  oncancel={handleCancel}
  onclick={handleBackdropClick}
  onkeydown={handleKeydown}
>
  <header class="sheet-header">
    <div class="sheet-heading">
      <p class="eyebrow">{dateLabel}</p>
      <h2 id="seat-sheet-title">Seat {status.seat}</h2>
    </div>
    <button
      class="sheet-close"
      type="button"
      aria-label="Close seat details"
      onclick={onClose}
    >
      <svg
        viewBox="0 0 24 24"
        width="20"
        height="20"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
      >
        <path d="M6 6l12 12M18 6 6 18" />
      </svg>
    </button>
  </header>

  <div class="sheet-body">
    <p class="state-banner state-{status.state}">
      <span class="state-mark" aria-hidden="true"></span>
      <span>{statusText}</span>
    </p>

    {#if error}
      <p class="sheet-alert" role="alert">{error}</p>
    {/if}

    <section class="sheet-section" aria-labelledby="timeline-heading">
      <h3 id="timeline-heading">Timeline</h3>
      <ol class="timeline" aria-label="Seat timeline for the day">
        {#each status.slots as slot (slot.hour)}
          {@const who = slotWho(slot)}
          {@const label = `${displayRange(slot.hour, slot.hour + 1)}: ${who}`}
          <li
            class="segment seg-{slotKind(slot)}"
            class:seg-past={slotPast(slot.hour)}
            aria-label={label}
            title={label}
          >
            <span class="seg-hour" aria-hidden="true"
              >{String(slot.hour).padStart(2, '0')}</span
            >
            <span class="seg-mark" aria-hidden="true"></span>
          </li>
        {/each}
      </ol>
      <div class="timeline-axis" aria-hidden="true">
        <span>08:00</span><span>12:00</span><span>16:00</span><span>20:00</span>
      </div>
      {#if status.freeRanges.length > 0}
        <p class="free-summary">Free: {freeSummary}</p>
      {/if}
    </section>

    {#if status.bookings.length > 0}
      <section class="sheet-section" aria-labelledby="bookings-heading">
        <h3 id="bookings-heading">Bookings on this seat</h3>
        <ul class="booking-list">
          {#each status.bookings as booking (booking.id)}
            <li class="booking-row">
              <span class="booking-hours"
                >{displayRange(booking.startHour, booking.endHour)}</span
              >
              <span class="booking-who">
                {bookingName(booking)}{#if booking.isGuest && booking.guestName}<span
                    class="guest-name"> · {booking.guestName}</span
                  >{/if}
              </span>
              {#if canCancel(booking)}
                <button
                  class="row-action"
                  type="button"
                  disabled={busy}
                  onclick={() => onCancel(booking.id)}>{cancelLabel(booking)}</button
                >
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if past}
      <p class="muted-note">Past days are read-only.</p>
    {:else if isOwner && bookableToday}
      <section class="sheet-section action-section" aria-labelledby="owner-heading">
        <h3 id="owner-heading">Your fixed seat</h3>
        <p class="muted-copy">
          You are present all day by default. Mark hours away to release them, and
          come back only for hours nobody booked.
        </p>
        {#if status.awayRanges.length > 0}
          <p class="muted-copy">Away now: {awaySummary}.</p>
        {/if}
        {@render hourPicker(false)}
        <div class="undo-row">
          <button
            class="undo-action"
            type="button"
            disabled={busy}
            onclick={() => onUndoAway({ startHour, endHour })}
            >{busy ? 'Saving…' : "I'm back"}</button
          >
        </div>
      </section>
    {:else if isOwner}
      <p class="muted-note">Today's hours have passed. Pick another day.</p>
    {:else if hasFree && bookableToday}
      <section class="sheet-section action-section" aria-labelledby="book-heading">
        <h3 id="book-heading">Book this seat</h3>
        <p class="muted-copy">
          Pick hours that are free. Several people can share a seat on the same day.
        </p>
        {@render hourPicker(true)}
        <label class="guest-toggle">
          <input type="checkbox" bind:checked={guest} disabled={busy} />
          <span>Book for a guest</span>
        </label>
        {#if guest}
          <label class="guest-field">
            <span class="field-label">Guest name (optional)</span>
            <input
              class="text-input"
              type="text"
              maxlength="24"
              bind:value={guestName}
              disabled={busy}
              placeholder="Guest name"
            />
          </label>
        {/if}
      </section>
    {:else}
      <p class="muted-note">
        {#if hasFree}
          Today's hours have passed. Pick another day.
        {:else if date === today}
          This seat has no free hours left today.
        {:else}
          This seat has no free hours on this day.
        {/if}
      </p>
    {/if}
  </div>

  {#if !past && isOwner && bookableToday}
    <footer class="sheet-footer">
      <button
        class="action-primary"
        type="button"
        disabled={busy}
        onclick={() => onAway({ startHour, endHour })}
        >{busy ? 'Saving…' : "I'm away these hours"}</button
      >
      <button
        class="action-secondary"
        type="button"
        disabled={busy || !canBookWeek}
        onclick={() => onAwayWeek({ startHour, endHour })}
        >{busy ? 'Saving…' : "I'm away the whole week"}</button
      >
    </footer>
  {:else if !past && !isOwner && hasFree && bookableToday}
    <footer class="sheet-footer">
      <button
        class="action-primary"
        type="button"
        disabled={busy}
        onclick={() => onBook({ startHour, endHour }, guest, guestName)}
        >{busy ? 'Booking…' : guest ? 'Book for a guest' : 'Book this day'}</button
      >
      {#if canBookWeek}
        <button
          class="action-secondary"
          type="button"
          disabled={busy}
          onclick={() => onBookWeek({ startHour, endHour }, guest, guestName)}
          >{busy ? 'Booking…' : guest ? 'Book the whole week for a guest' : 'Book the whole week'}</button
        >
      {/if}
    </footer>
  {/if}
</dialog>

<style>
  .seat-sheet {
    position: fixed;
    inset: auto 0 0 0;
    width: 100%;
    max-width: 100%;
    height: auto;
    max-height: min(82dvh, 720px);
    margin: 0;
    padding: 0;
    overflow: hidden;
    background: var(--raised);
    border: 0;
    border-radius: 24px 24px 0 0;
    box-shadow: var(--shadow-sheet);
    color: var(--ink);
    font-family: var(--font-sans);
    font-size: 16px;
    line-height: 1.5;
  }

  .seat-sheet[open] {
    display: flex;
    flex-direction: column;
    animation: sheet-enter var(--dur-sheet) var(--ease-sheet-in) both;
  }

  .seat-sheet:focus,
  .seat-sheet:focus-visible {
    outline: none;
  }

  .seat-sheet::backdrop {
    background: var(--scrim);
    animation: scrim-fade var(--dur-sheet) var(--ease-standard) both;
  }

  @keyframes sheet-enter {
    from {
      opacity: 0;
      transform: translateY(24px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes scrim-fade {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  .sheet-header {
    display: flex;
    flex: 0 0 auto;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 20px;
    border-bottom: 1px solid var(--line);
    background: var(--raised);
  }

  .sheet-heading {
    min-width: 0;
  }

  .eyebrow {
    margin: 0 0 2px;
    color: var(--muted);
    font-size: 11px;
    font-weight: 600;
    line-height: 14px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .sheet-heading h2 {
    margin: 0;
    overflow-wrap: anywhere;
    color: var(--ink);
    font-size: 22px;
    font-weight: 650;
    line-height: 28px;
    letter-spacing: -0.01em;
  }

  .sheet-close {
    display: inline-flex;
    width: 44px;
    height: 44px;
    flex: 0 0 44px;
    align-items: center;
    justify-content: center;
    padding: 0;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 10px;
    color: var(--ink);
    cursor: pointer;
    transition:
      background-color var(--dur-color) var(--ease-standard),
      border-color var(--dur-color) var(--ease-standard),
      color var(--dur-color) var(--ease-standard);
  }

  .sheet-close:hover:not(:disabled) {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent-soft-ink);
  }

  .sheet-body {
    flex: 1 1 auto;
    min-height: 0;
    padding: 20px 20px 24px;
    overflow-y: auto;
    overscroll-behavior: contain;
    background: var(--raised);
  }

  .state-banner {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    margin: 0 0 20px;
    padding: 12px;
    overflow-wrap: anywhere;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 10px;
    color: var(--ink);
    font-size: 14px;
    font-weight: 600;
    line-height: 20px;
  }

  .state-banner > span:last-child {
    min-width: 0;
  }

  .state-mark {
    width: 6px;
    height: 6px;
    flex: 0 0 6px;
    margin-top: 7px;
    background: currentColor;
    border-radius: 50%;
  }

  .state-free {
    background: var(--seat-free-fill);
    border-color: var(--seat-free-border);
    color: var(--seat-free-ink);
  }

  .state-free .state-mark {
    background: var(--seat-free-dot);
  }

  .state-taken {
    background: var(--seat-taken-fill);
    border-color: var(--seat-taken-border);
    color: var(--seat-taken-ink);
  }

  .state-taken .state-mark {
    background: var(--seat-taken-border);
  }

  .state-mine {
    background: var(--seat-mine-fill);
    border-color: var(--seat-mine-border);
    color: var(--seat-mine-ink);
  }

  .state-mine .state-mark {
    background: var(--seat-mine-border);
  }

  .state-fixed,
  .state-mine-fixed {
    background: var(--seat-fixed-fill);
    border-color: var(--seat-fixed-border);
    color: var(--seat-fixed-ink);
  }

  .state-fixed .state-mark,
  .state-mine-fixed .state-mark {
    background: var(--seat-fixed-border);
  }

  .state-released {
    background: var(--seat-released-fill);
    border-color: var(--seat-released-border);
    color: var(--seat-released-ink);
  }

  .state-released .state-mark {
    background: var(--seat-released-border);
  }

  .state-partial {
    background: var(--seat-free-fill);
    border-color: var(--part-free-border);
    color: var(--seat-free-ink);
  }

  .state-partial .state-mark {
    background: linear-gradient(
      90deg,
      var(--success) 0 50%,
      var(--line-strong) 50% 100%
    );
  }

  .sheet-alert {
    margin: 0 0 20px;
    padding: 12px;
    overflow-wrap: anywhere;
    background: var(--danger-soft);
    border: 1px solid var(--danger);
    border-radius: 10px;
    color: var(--danger);
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
  }

  .sheet-section {
    margin: 0;
  }

  .sheet-section + .sheet-section {
    margin-top: 20px;
  }

  .sheet-section + .action-section {
    margin-top: 24px;
  }

  .sheet-section h3 {
    margin: 0 0 8px;
    color: var(--ink);
    font-size: 14px;
    font-weight: 600;
    line-height: 20px;
  }

  .muted-copy {
    margin: 0 0 12px;
    overflow-wrap: anywhere;
    color: var(--muted);
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
  }

  .muted-note {
    margin: 20px 0 0;
    overflow-wrap: anywhere;
    color: var(--muted);
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
  }

  .timeline {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    grid-auto-rows: 40px;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .segment {
    position: relative;
    display: flex;
    height: 40px;
    min-height: 40px;
    max-height: 40px;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    overflow: hidden;
    background: var(--seat-free-fill);
    border: 1px solid var(--line-strong);
    border-radius: 4px;
    color: var(--seat-free-ink);
    font-family: var(--font-mono);
    font-size: 10px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    line-height: 12px;
  }

  .seg-hour {
    position: relative;
    z-index: 1;
    font-size: 10px;
    line-height: 12px;
  }

  .seg-mark {
    position: relative;
    z-index: 1;
  }

  .seg-mark {
    width: 6px;
    height: 6px;
    background: var(--seat-free-dot);
    border-radius: 50%;
  }

  .seg-mine,
  .seg-guest {
    background: var(--seat-mine-fill);
    border-color: var(--seat-mine-border);
    color: var(--seat-mine-ink);
  }

  .seg-mine .seg-mark,
  .seg-guest .seg-mark {
    background: var(--seat-mine-border);
  }

  .seg-fixed {
    background: var(--seat-fixed-fill);
    border-color: var(--seat-fixed-border);
    color: var(--seat-fixed-ink);
  }

  .seg-fixed .seg-mark {
    background: var(--seat-fixed-border);
  }

  .seg-mine-fixed {
    background: var(--seat-fixed-fill);
    border-color: var(--accent);
    color: var(--seat-fixed-ink);
  }

  .seg-mine-fixed .seg-mark {
    background: var(--accent);
  }

  .seg-taken {
    background-color: var(--seat-taken-fill);
    border-color: var(--seat-taken-border);
    color: var(--seat-taken-ink);
  }

  .seg-taken::before {
    position: absolute;
    inset: 0;
    content: "";
    background-image: repeating-linear-gradient(
      45deg,
      transparent 0 7px,
      var(--seat-taken-border) 7px 8px
    );
    border-radius: 3px;
    opacity: 0.5;
  }

  .seg-taken .seg-mark {
    background: var(--seat-taken-border);
  }

  .seg-released {
    background: var(--seat-released-fill);
    border: 1px dashed var(--seat-released-border);
    color: var(--seat-released-ink);
  }

  .seg-released .seg-mark {
    background: var(--seat-released-border);
  }

  .seg-past {
    background: transparent;
    border-color: var(--line);
    border-style: solid;
    color: var(--muted);
  }

  .seg-past::before {
    position: absolute;
    inset: 0;
    content: "";
    background: var(--surface);
    border-radius: 3px;
    opacity: 0.45;
  }

  .seg-past .seg-mark {
    background: var(--muted);
  }

  .timeline-axis {
    position: relative;
    height: 16px;
    margin-top: 4px;
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 10px;
    font-variant-numeric: tabular-nums;
    line-height: 12px;
  }

  .timeline-axis span {
    position: absolute;
    top: 0;
    white-space: nowrap;
  }

  .timeline-axis span:nth-child(1) {
    left: 0;
  }

  .timeline-axis span:nth-child(2) {
    left: 33.333%;
    transform: translateX(-50%);
  }

  .timeline-axis span:nth-child(3) {
    left: 66.667%;
    transform: translateX(-50%);
  }

  .timeline-axis span:nth-child(4) {
    left: 100%;
    transform: translateX(-100%);
  }

  .free-summary {
    margin: 8px 0 0;
    overflow-wrap: anywhere;
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 12px;
    font-weight: 500;
    line-height: 16px;
  }

  .booking-list {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .booking-row {
    display: grid;
    min-height: 44px;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
    padding: 6px 0;
    border-bottom: 1px solid var(--line);
  }

  .booking-row:last-child {
    border-bottom: 0;
  }

  .booking-hours {
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 12px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    line-height: 16px;
    white-space: nowrap;
  }

  .booking-who {
    min-width: 0;
    overflow-wrap: anywhere;
    color: var(--ink);
    font-size: 13px;
    line-height: 18px;
  }

  .guest-name {
    color: var(--muted);
  }

  .row-action {
    display: inline-flex;
    min-width: 44px;
    min-height: 44px;
    align-items: center;
    justify-content: center;
    padding: 0 10px;
    background: var(--surface);
    border: 1px solid var(--danger);
    border-radius: 8px;
    color: var(--danger);
    font-size: 13px;
    font-weight: 600;
    line-height: 18px;
    cursor: pointer;
    transition:
      background-color var(--dur-color) var(--ease-standard),
      border-color var(--dur-color) var(--ease-standard),
      color var(--dur-color) var(--ease-standard);
  }

  .row-action:hover:not(:disabled) {
    background: var(--danger-soft);
    border-color: var(--danger);
  }

  .row-action:disabled {
    border-color: var(--line);
    color: var(--muted);
    cursor: not-allowed;
  }

  .preset-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .preset-chip {
    display: inline-flex;
    min-height: 44px;
    align-items: center;
    justify-content: center;
    padding: 0 14px;
    background: var(--surface);
    border: 1px solid var(--line-strong);
    border-radius: 999px;
    color: var(--ink);
    font-size: 12px;
    font-weight: 600;
    line-height: 16px;
    cursor: pointer;
    transition:
      background-color var(--dur-color) var(--ease-standard),
      border-color var(--dur-color) var(--ease-standard),
      color var(--dur-color) var(--ease-standard);
  }

  .preset-chip:hover:not(:disabled) {
    background: var(--accent-soft);
    border-color: var(--accent);
  }

  .preset-chip.active {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent-soft-ink);
  }

  .preset-chip.preset-free {
    border-color: var(--success);
    color: var(--success);
  }

  .preset-chip.preset-free.active {
    background: var(--success-soft);
    border-color: var(--success);
    color: var(--success);
  }

  .preset-chip:disabled {
    background: var(--bg);
    border-color: var(--line);
    color: var(--muted);
    cursor: not-allowed;
  }

  .hour-fields {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
    margin-top: 12px;
  }

  .field {
    min-width: 0;
  }

  .field-label {
    display: block;
    margin-bottom: 6px;
    color: var(--muted);
    font-size: 11px;
    font-weight: 600;
    line-height: 14px;
    letter-spacing: 0.08em;
  }

  .time-select {
    width: 100%;
    height: 48px;
    padding: 0 12px;
    background: var(--surface);
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    color: var(--ink);
    font-size: 14px;
    font-variant-numeric: tabular-nums;
    line-height: 20px;
    cursor: pointer;
    transition:
      border-color var(--dur-color) var(--ease-standard),
      background-color var(--dur-color) var(--ease-standard);
  }

  .time-select:hover:not(:disabled) {
    border-color: var(--ink);
  }

  .time-select:focus-visible {
    outline: 3px solid var(--focus);
    outline-offset: 2px;
    border-color: var(--accent);
    box-shadow: inset 0 0 0 1px var(--accent);
  }

  .time-select:disabled {
    background: var(--bg);
    color: var(--muted);
    cursor: not-allowed;
  }

  .guest-toggle {
    display: flex;
    min-height: 44px;
    align-items: center;
    gap: 10px;
    margin-top: 12px;
    color: var(--ink);
    font-size: 14px;
    font-weight: 500;
    line-height: 20px;
    cursor: pointer;
  }

  .guest-toggle input {
    width: 20px;
    height: 20px;
    flex: 0 0 20px;
    accent-color: var(--accent);
    cursor: pointer;
  }

  .guest-field {
    display: block;
    margin-top: 12px;
  }

  .text-input {
    width: 100%;
    height: 48px;
    padding: 0 12px;
    background: var(--surface);
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    color: var(--ink);
    font-size: 14px;
    line-height: 20px;
    transition:
      border-color var(--dur-color) var(--ease-standard),
      background-color var(--dur-color) var(--ease-standard);
  }

  .text-input::placeholder {
    color: var(--muted);
  }

  .text-input:hover:not(:disabled) {
    border-color: var(--ink);
  }

  .text-input:focus-visible {
    outline: 3px solid var(--focus);
    outline-offset: 2px;
    border-color: var(--accent);
    box-shadow: inset 0 0 0 1px var(--accent);
  }

  .text-input:disabled {
    background: var(--bg);
    color: var(--muted);
    cursor: not-allowed;
  }

  .undo-row {
    display: flex;
    justify-content: flex-end;
    margin-top: 12px;
  }

  .undo-action {
    display: inline-flex;
    min-width: 44px;
    min-height: 44px;
    align-items: center;
    justify-content: center;
    padding: 0 16px;
    background: var(--surface);
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    color: var(--ink);
    font-size: 13px;
    font-weight: 600;
    line-height: 18px;
    cursor: pointer;
    transition:
      background-color var(--dur-color) var(--ease-standard),
      border-color var(--dur-color) var(--ease-standard);
  }

  .undo-action:hover:not(:disabled) {
    background: var(--accent-soft);
    border-color: var(--accent);
  }

  .undo-action:disabled {
    border-color: var(--line);
    color: var(--muted);
    cursor: not-allowed;
  }

  .sheet-footer {
    display: flex;
    flex: 0 0 auto;
    flex-direction: column;
    gap: 8px;
    padding: 12px;
    padding-bottom: calc(12px + env(safe-area-inset-bottom));
    border-top: 1px solid var(--line);
    background: var(--raised);
  }

  .action-primary,
  .action-secondary {
    display: inline-flex;
    width: 100%;
    align-items: center;
    justify-content: center;
    padding: 0 16px;
    border-radius: 10px;
    font-size: 14px;
    font-weight: 600;
    line-height: 20px;
    cursor: pointer;
    transition:
      background-color var(--dur-color) var(--ease-standard),
      border-color var(--dur-color) var(--ease-standard),
      color var(--dur-color) var(--ease-standard),
      transform var(--dur-press) var(--ease-standard);
  }

  .action-primary {
    min-height: 48px;
    background: var(--accent);
    border: 1px solid var(--accent);
    color: var(--on-accent);
  }

  .action-primary:hover:not(:disabled) {
    background: var(--accent-hover);
    border-color: var(--accent-hover);
  }

  .action-primary:active:not(:disabled) {
    background: var(--accent-pressed);
    border-color: var(--accent-pressed);
    transform: scale(0.99);
  }

  .action-primary:disabled {
    background: var(--surface);
    border-color: var(--line);
    color: var(--muted);
    cursor: not-allowed;
  }

  .action-secondary {
    min-height: 44px;
    background: var(--surface);
    border: 1px solid var(--line-strong);
    color: var(--ink);
  }

  .action-secondary:hover:not(:disabled) {
    background: var(--accent-soft);
    border-color: var(--accent);
  }

  .action-secondary:active:not(:disabled) {
    background: var(--accent-soft);
    border-color: var(--accent);
  }

  .action-secondary:disabled {
    background: var(--surface);
    border-color: var(--line);
    color: var(--muted);
    cursor: not-allowed;
  }

  .seat-sheet button:focus-visible,
  .seat-sheet input:focus-visible,
  .seat-sheet select:focus-visible {
    outline: 3px solid var(--focus);
    outline-offset: 2px;
  }

  @media (min-width: 600px) {
    .seat-sheet {
      inset: 12px 12px 12px auto;
      width: 440px;
      max-width: 440px;
      height: calc(100dvh - 24px);
      max-height: none;
      border: 1px solid var(--line);
      border-radius: 20px;
    }

    .sheet-header {
      padding: 24px;
    }

    .sheet-body {
      padding: 20px 24px 24px;
    }

    .segment {
      font-size: 12px;
      line-height: 14px;
    }

    .seg-hour {
      font-size: 12px;
      line-height: 14px;
    }

    .timeline-axis {
      font-size: 12px;
      line-height: 14px;
    }

    .sheet-footer {
      padding-bottom: 12px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .seat-sheet[open],
    .seat-sheet::backdrop {
      animation: none;
    }

    .seat-sheet *,
    .seat-sheet *::before,
    .seat-sheet *::after {
      transition-duration: 0ms !important;
    }
  }
</style>
