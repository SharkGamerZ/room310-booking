<script lang="ts">
  /**
   * Seat details: the desktop seat card and the phone seat sheet. The seat's
   * day strip is the booking control: drag across hours (once for each time
   * slot you want), then press the one primary button. Every block keeps a fixed height, so nothing moves when the
   * day, the seat or the selection changes; a day that cannot be booked shows a
   * short note in the same space.
   */
  import { untrack } from 'svelte';
  import {
    DAY_END_HOUR,
    DAY_START_HOUR,
    formatHour,
    type Booking,
    type HourRange,
    type Person,
    type RoomState,
    type SeatStatus
  } from '../../worker/rules';
  import {
    actionOf,
    activeSel,
    defaultPick,
    groupsOf,
    largestSpan,
    makePick,
    moveCandidate,
    otherSeatBookings,
    overlapsAny,
    pickGroup,
    prunePick,
    rangesText,
    repeatPreview,
    seatCells,
    selHours,
    selText,
    slotsText,
    totalHours,
    type Pick
  } from '../lib/booking';
  import { dayNumber, weekdayShort } from '../lib/dates';
  import { shortRange, type PlanSeat } from '../lib/plan';
  import {
    includedDays,
    repeatAfterKindChange,
    repeatAllowed,
    sheetSummary,
    toggleSkipped,
    weekAwayLine,
    wholeDayBack
  } from '../lib/seat-copy';
  import HourPicker from './HourPicker.svelte';

  let {
    status,
    spot,
    people,
    room,
    weekDays,
    viewerId,
    date,
    dateLabel,
    today,
    nowHour,
    hour,
    past,
    closedLabel = null,
    busy,
    error,
    compact,
    usualHours = null,
    onHour,
    onClose,
    onBook,
    onBookRanges,
    onMove,
    onCancel,
    onAway,
    onAwayWeek,
    onUndoAway,
    onShare
  }: {
    status: SeatStatus;
    /** The seat at the hour shown on the plan (colours the seat badge). */
    spot: PlanSeat;
    people: Person[];
    /** Everything booked this week, for the repeat preview and the second-seat check. */
    room: RoomState;
    weekDays: string[];
    viewerId: string;
    date: string;
    dateLabel: string;
    today: string;
    nowHour: number;
    hour: number;
    past: boolean;
    /** Label of the closure when the office is closed on this day, else null. */
    closedLabel?: string | null;
    busy: boolean;
    error: string;
    /** Phone sheet layout. */
    compact: boolean;
    /** The person's usual hours: preselected when they are free on this seat. */
    usualHours?: { start: number; end: number } | null;
    onHour: (hour: number) => void;
    onClose: () => void;
    onBook: (range: HourRange, guest: boolean, guestName: string) => void;
    /**
     * Several separate ranges at once (one booking per range, all or nothing).
     * `days` are the dates to book (the repeat preview's days), or null for just this day.
     * Resolves to the reason when it failed (nothing stays booked), else null.
     */
    onBookRanges: (ranges: HourRange[], days: string[] | null, guest: boolean, guestName: string) => Promise<string | null>;
    onMove: (fromId: string, range: HourRange) => void;
    onCancel: (booking: Booking) => void;
    onAway: (range: HourRange) => void;
    /** "I'm away" on several days (the dates the person left switched on). */
    onAwayWeek: (range: HourRange, days: string[]) => void;
    /** "I'm back"; `wholeDay` takes every away hour of today back, the ones already gone too. */
    onUndoAway: (range: HourRange, wholeDay?: boolean) => void;
    /** Copy or share a link that opens this day, hour and seat. */
    onShare: () => void;
  } = $props();

  let minStart = $derived(date === today ? Math.max(DAY_START_HOUR, nowHour) : DAY_START_HOUR);
  let isOwner = $derived(status.owner?.id === viewerId);
  let closedToday = $derived(date === today && nowHour >= DAY_END_HOUR);
  let actionable = $derived(!past && !closedToday && closedLabel === null);

  let cells = $derived(seatCells(status, people, viewerId, minStart, actionable));
  let groups = $derived(groupsOf(cells));

  let pick = $state<Pick>(
    untrack(() =>
      defaultPick(
        groupsOf(seatCells(status, people, viewerId, minStart, actionable)),
        hour,
        status.owner?.id === viewerId,
        usualHours
      )
    )
  );
  let repeat = $state(false);
  /** Going away for several days is read once more before it is saved (a week away is easy to tap by mistake). */
  let confirmingWeek = $state(false);
  /** "I'm back" today takes the whole day back (earlier away hours too) unless this is switched off. */
  let wholeDay = $state(true);
  /** Days of "Every day this week" the person switched off. */
  let skipped = $state<string[]>([]);
  let guest = $state(false);
  let guestName = $state('');
  let confirming = $state(false);

  /** The first (for everything but booking, the only) range. */
  let sel = $derived(pick.ranges[0] ?? null);
  let ranges = $derived(pick.ranges);
  let multi = $derived(ranges.length > 1);
  let group = $derived(pickGroup(groups, pick));
  let action = $derived(actionOf(group));
  let hours = $derived(totalHours(ranges));
  let text = $derived(multi ? rangesText(ranges) : selText(sel));
  /** What the button and the repeat button say about the ranges (shorter when it has to share the line). */
  let shortText = $derived(multi ? slotsText(ranges) : text);

  /** Why the last "Book" of several slots failed; cleared by the next change of the picks. */
  let failure = $state('');

  // The seat's hours can change under the picker (a reload after someone else booked): drop what is no longer free.
  $effect(() => {
    const current = groups;
    untrack(() => {
      const next = prunePick(current, pick);
      if (next !== pick) pick = next;
    });
  });

  async function bookMany(list: HourRange[], days: string[] | null, asGuest: boolean, name: string): Promise<void> {
    failure = '';
    const reason = await onBookRanges(list, days, asGuest, name);
    if (reason) failure = reason;
  }

  function setPick(next: Pick): void {
    pick = next;
    confirming = false;
    confirmingWeek = false;
    failure = '';
    const at = activeSel(next);
    if (at) onHour(at.start);
  }

  /* ---------- derived facts about the selection ---------- */
  let canRepeat = $derived(repeatAllowed(action.kind));
  let canGuest = $derived(action.kind === 'book');
  // Away is about the shown day only: when the sheet starts to mark away, "Every day this week" is off again.
  let lastKind: string = untrack(() => action.kind);
  $effect(() => {
    const next = action.kind;
    untrack(() => {
      const after = repeatAfterKindChange(lastKind as Parameters<typeof repeatAfterKindChange>[0], next, repeat);
      lastKind = next;
      if (after !== repeat) repeat = after;
      confirmingWeek = false;
    });
  });
  function setRepeat(value: boolean): void {
    repeat = value;
    confirmingWeek = false;
  }
  /** Away hours earlier today that "I'm back" can take back too (see wholeDayBack). */
  let backScope = $derived(
    action.kind === 'back' && isOwner
      ? wholeDayBack({ date, today, nowHour, awayRanges: status.awayRanges, selStart: sel ? sel.start : null })
      : { offer: false, pastHours: 0 }
  );
  let wholeDayOn = $derived(backScope.offer && wholeDay);
  /** "All day": the largest span of what the selection is about (an owner's present or released hours). */
  let freeSpan = $derived(
    largestSpan(groups, isOwner ? (group === 'released' ? 'released' : 'present') : 'free')
  );
  let others = $derived(isOwner ? [] : otherSeatBookings(room, viewerId, date, status.seat));
  let preview = $derived(
    repeat && sel && canRepeat
      ? repeatPreview({
          state: room,
          days: weekDays,
          mode: action.kind === 'away' ? 'away' : 'book',
          personId: viewerId,
          seat: status.seat,
          sel: ranges,
          today,
          nowHour,
          guest: guest && canGuest
        })
      : []
  );
  /** The days that will really be used: allowed by the rules and not switched off. */
  let included = $derived(includedDays(preview, skipped));
  let repeatDays = $derived(included.length);
  let skips = $derived(preview.filter((day) => !day.ok));
  let repeating = $derived(repeat && canRepeat && sel !== null);
  /** The selection already covers the whole span "All day" would pick. */
  let isAllDay = $derived(
    freeSpan !== null && sel !== null && !multi && sel.start === freeSpan.start && sel.end === freeSpan.end
  );
  /** One plain line before the button: which seat, which day, which hours. */
  let summary = $derived.by((): string => {
    const kind = action.kind;
    if (!sel || kind === 'none') return '';
    if (kind === 'back' && wholeDayOn) {
      return `You take seat ${status.seat} back for the whole day.`;
    }
    return sheetSummary({
      kind,
      seat: status.seat,
      date,
      days: repeating ? included : null,
      slots: ranges.map((range) => ({ startHour: range.start, endHour: range.end })),
      guest: guest && canGuest
    });
  });

  function toggleDay(day: string): void {
    skipped = toggleSkipped(skipped, day);
  }
  let ownBooking = $derived(
    action.kind === 'cancel' ? (status.bookings.find((booking) => booking.id === action.bookingId) ?? null) : null
  );
  let awayAll = $derived(
    action.kind === 'away' &&
      sel !== null &&
      !multi &&
      sel.start === minStart &&
      sel.end === DAY_END_HOUR &&
      cells.filter((cell) => cell.hour >= minStart).every((cell) => cell.group === 'present')
  );

  let note = $derived.by((): string => {
    if (closedLabel !== null) return `Closed · ${closedLabel}. Nothing can be booked or changed.`;
    if (past) return 'Past days are read-only: you can look, not book.';
    if (closedToday) return "Today's hours have passed. Pick another day to book.";
    if (!groups.some((entry) => entry !== null)) {
      return isOwner
        ? 'Nothing left to change on this seat today.'
        : date === today
          ? 'This seat has no free hours left today.'
          : 'This seat has no free hours on this day.';
    }
    return '';
  });

  /* ---------- what the one button says ---------- */
  let primary = $derived.by((): { label: string; disabled: boolean; tone: 'primary' | 'danger' } => {
    if (busy) {
      return { label: action.kind === 'book' ? 'Booking…' : 'Saving…', disabled: true, tone: 'primary' };
    }
    if (!sel || action.kind === 'none') {
      return { label: 'Pick your hours', disabled: true, tone: 'primary' };
    }
    const days = `${repeatDays} day${repeatDays === 1 ? '' : 's'}`;
    switch (action.kind) {
      case 'book':
        if (repeat) return { label: `Book ${days} · ${text}`, disabled: repeatDays === 0, tone: 'primary' };
        return {
          label: guest ? `Book ${multi ? shortText : text} for a guest` : `Book ${text}`,
          disabled: false,
          tone: 'primary'
        };
      case 'away':
        if (repeat) return { label: `Away ${days}: check and confirm`, disabled: repeatDays === 0, tone: 'primary' };
        return {
          label: awayAll ? (date === today ? "I'm away today" : "I'm away all day") : `I'm away ${text}`,
          disabled: false,
          tone: 'primary'
        };
      case 'back':
        return { label: wholeDayOn ? "I'm back, whole day" : `I'm back ${text}`, disabled: false, tone: 'primary' };
      case 'cancel': {
        const started = ownBooking !== null && ownBooking.date === today && nowHour > ownBooking.startHour;
        return { label: started ? `End now · ${text}` : `Cancel ${text}`, disabled: false, tone: 'danger' };
      }
    }
  });

  function submit(): void {
    if (busy || !sel || primary.disabled) return;
    const range = { startHour: sel.start, endHour: sel.end };
    const list = ranges.map((entry) => ({ startHour: entry.start, endHour: entry.end }));
    switch (action.kind) {
      case 'book':
        if (!repeat && !guest && others.length > 0) {
          confirming = true;
        } else if (multi || repeat) {
          void bookMany(list, repeat ? included : null, guest, guestName);
        } else {
          onBook(range, guest, guestName);
        }
        break;
      case 'away':
        // One day goes through at once; several days wait for a second, explicit tap on the full sentence.
        if (repeat) confirmingWeek = true;
        else onAway(range);
        break;
      case 'back':
        if (wholeDayOn) onUndoAway({ startHour: DAY_START_HOUR, endHour: DAY_END_HOUR }, true);
        else onUndoAway(range);
        break;
      case 'cancel':
        if (ownBooking) onCancel(ownBooking);
        break;
    }
  }

  function confirmWeek(): void {
    if (busy || !sel || repeatDays === 0) return;
    onAwayWeek({ startHour: sel.start, endHour: sel.end }, included);
  }

  let candidate = $derived(sel && !multi ? moveCandidate(others, sel) : null);
  let bothPossible = $derived(ranges.length > 0 && ranges.every((range) => !overlapsAny(others, range)));

  function bookBoth(): void {
    const list = ranges.map((range) => ({ startHour: range.start, endHour: range.end }));
    if (list.length > 1) void bookMany(list, null, false, '');
    else if (list[0]) onBook(list[0], false, '');
  }

  function pickAllDay(): void {
    if (freeSpan) setPick(makePick([freeSpan], freeSpan.start));
  }

  /* ---------- labels ---------- */
  function nameOf(booking: Booking): string {
    const owner = people.find((person) => person.id === booking.personId)?.name ?? 'someone';
    if (!booking.isGuest) return owner;
    return `Guest of ${owner}${booking.guestName ? ` (${booking.guestName})` : ''}`;
  }

  /** One line about the whole day on this seat. */
  let dayLine = $derived.by((): string => {
    const parts: string[] = [];
    if (status.owner) {
      parts.push(isOwner ? 'Your seat' : `${status.owner.name}'s seat`);
      if (status.awayRanges.length > 0) {
        parts.push(`Away ${status.awayRanges.map((range) => shortRange([range.startHour, range.endHour])).join(', ')}`);
      }
    }
    const booked = status.bookings.map(
      (booking) =>
        `${booking.personId === viewerId && !booking.isGuest ? 'You' : nameOf(booking)} ${shortRange([booking.startHour, booking.endHour])}`
    );
    if (booked.length > 0) parts.push(booked.join(', '));
    if (!status.owner) {
      const free = status.freeRanges;
      if (free.length === 1 && free[0].startHour === DAY_START_HOUR && free[0].endHour === DAY_END_HOUR) {
        parts.push('Free all day');
      } else if (free.length > 0) {
        parts.push(`Free ${free.map((range) => shortRange([range.startHour, range.endHour])).join(', ')}`);
      }
    }
    return parts.join(' · ') || 'Free all day';
  });

  let skipText = $derived(
    skips.length === 0
      ? ''
      : `Not ${skips.map((day) => `${weekdayShort(day.date)} (${day.why})`).join(', ')}.`
  );
  let hint = $derived.by((): { text: string; tone: 'info' | 'warn' | 'error' } | null => {
    if (failure) return { text: failure, tone: 'error' };
    if (error) return { text: error, tone: 'error' };
    if (others.length > 0 && action.kind === 'book' && !guest && !repeat) {
      const first = others[0];
      return {
        text: `You already have seat ${first.seat} on this day (${shortRange([first.startHour, first.endHour])}).`,
        tone: 'warn'
      };
    }
    return null;
  });
  let stripLabel = $derived(
    `Seat ${status.seat} on ${dateLabel}, ${formatHour(DAY_START_HOUR)} to ${formatHour(DAY_END_HOUR)}. Drag across the hours to choose, once for each time slot. Arrow keys move, shift and arrows extend, space adds or removes an hour, delete removes a slot.`
  );
  let selectionSpoken = $derived(
    !sel
      ? 'No hours selected.'
      : action.kind === 'cancel'
        ? `Your booking ${text} is selected.`
        : `${ranges.map((range) => selText(range)).join(' and ')} selected, ${hours} ${hours === 1 ? 'hour' : 'hours'}.`
  );
</script>

<div class="sp" class:compact aria-busy={busy ? 'true' : undefined}>
  <div class="head">
    <span class="num k-{spot.kind}" aria-hidden="true">{status.seat}</span>
    <div class="title">
      <h2 id="seat-panel-title">Seat {status.seat} <span class="day">· {dateLabel}</span>{#if closedLabel !== null}<span class="tag">Closed</span>{:else if past}<span class="tag">Past</span>{/if}</h2>
      <p title={dayLine}>{dayLine}</p>
    </div>
    <button class="x share" type="button" aria-label="Share a link to this seat" title="Share a link to this seat" onclick={onShare}>
      <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M7.4 10.6a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-.9.9M10.6 7.4a3 3 0 0 0-4.2 0L3.8 10a3 3 0 0 0 4.2 4.2l.9-.9" /></svg>
    </button>
    <button class="x" type="button" aria-label="Close seat details" onclick={onClose}>
      <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M4 4l10 10M14 4L4 14" /></svg>
    </button>
  </div>

  <div class="pick">
    <HourPicker
      {cells}
      {pick}
      nowHour={date === today && nowHour >= DAY_START_HOUR && nowHour < DAY_END_HOUR ? nowHour : null}
      readOnly={!actionable}
      label={stripLabel}
      onPick={setPick}
      onEnter={submit}
    />
    <p class="sr" role="status" aria-live="polite">{selectionSpoken}</p>
  </div>

  <div class="lower" class:warn-open={confirming}>
    {#if note}
      <p class="lnote">{note}</p>
    {:else if confirming && others.length > 0 && sel}
      {@const first = candidate ?? others[0]}
      <div class="warn" role="alertdialog" aria-labelledby="warn-t">
        <p id="warn-t">
          You already have <b>seat {first.seat}</b> on {dateLabel} ({shortRange([first.startHour, first.endHour])}).{multi && !bothPossible ? ' Moving works with one slot.' : ''}
        </p>
        <div class="warn-row">
          {#if candidate}
            <button class="ui-btn btn primary" type="button" disabled={busy}
              onclick={() => sel && onMove(candidate.id, { startHour: sel.start, endHour: sel.end })}
              >{busy ? 'Moving…' : 'Move here'}</button>
          {/if}
          {#if bothPossible}
            <button class="ui-btn btn" class:primary={!candidate} type="button" disabled={busy}
              onclick={bookBoth}>Book both (split day)</button>
          {/if}
        </div>
        <button class="ui-link link" type="button" onclick={() => (confirming = false)}>Back</button>
      </div>
    {:else if confirmingWeek && repeating && sel}
      <div class="warn week" role="alertdialog" aria-labelledby="week-t">
        <p id="week-t"><b>{weekAwayLine(included, [{ startHour: sel.start, endHour: sel.end }])}</b> Seat {status.seat} opens for others on {included.length === 1 ? 'that day' : 'those days'}.</p>
        <div class="warn-row">
          <button class="ui-btn btn primary" type="button" disabled={busy || repeatDays === 0} onclick={confirmWeek}
            >{busy ? 'Saving…' : `Yes, I'm away ${repeatDays} day${repeatDays === 1 ? '' : 's'}`}</button>
          <button class="ui-btn btn" type="button" disabled={busy} onclick={() => (confirmingWeek = false)}>Back</button>
        </div>
      </div>
    {:else}
      <div class="opts">
        {#if canRepeat && action.kind === 'away'}
          <div class="scope" role="group" aria-label="How long are you away?">
            <button type="button" aria-pressed={!repeat} disabled={busy} onclick={() => setRepeat(false)}
              >{date === today ? 'Today only' : `${weekdayShort(date)} only`}</button>
            <button type="button" aria-pressed={repeat} disabled={busy} onclick={() => setRepeat(true)}>Whole week</button>
          </div>
        {:else if canRepeat}
          <label class="sw" class:off={busy}>
            <input type="checkbox" role="switch" bind:checked={repeat} disabled={busy} />
            <i aria-hidden="true"></i>
            <span>Every day this week</span>
          </label>
        {/if}
        <span class="grow"></span>
        {#if backScope.offer}
          <button class="ui-link link" type="button" aria-pressed={wholeDayOn} disabled={busy}
            onclick={() => (wholeDay = !wholeDay)}>{wholeDayOn ? 'Only from now on' : 'Whole day'}</button>
        {/if}
        {#if freeSpan && !isAllDay}
          <button class="ui-link link" type="button" disabled={busy} onclick={pickAllDay}>All day</button>
        {/if}
        {#if canGuest}
          <button class="ui-link link" type="button" aria-pressed={guest} disabled={busy}
            onclick={() => (guest = !guest)}>{guest ? 'Just me' : 'For a guest'}</button>
        {/if}
      </div>

      <div class="info" aria-live="polite">
        {#if hint && hint.tone === 'error'}
          <p class="msg error" role="alert">{hint.text}</p>
        {:else if repeating}
          <div class="days" role="group" aria-label="Days to include">
            {#each preview as day}
              {@const on = day.ok && !skipped.includes(day.date)}
              <button
                type="button"
                class="chip"
                class:ok={on}
                class:here={day.date === date}
                aria-pressed={on}
                disabled={!day.ok || busy}
                title={day.ok ? `${weekdayShort(day.date)} ${dayNumber(day.date)}` : `${weekdayShort(day.date)} ${dayNumber(day.date)}: not possible, ${day.why}`}
                aria-label={`${weekdayShort(day.date)} ${dayNumber(day.date)}: ${day.ok ? (on ? 'included' : 'left out') : `not possible, ${day.why}`}`}
                onclick={() => toggleDay(day.date)}
              >
                <b>{weekdayShort(day.date).slice(0, 2)}</b>
                <svg viewBox="0 0 12 12" aria-hidden="true">
                  {#if on}<path d="m2.5 6.4 2.3 2.3 4.7-5" />{:else}<path d="M3 3l6 6M9 3 3 9" />{/if}
                </svg>
              </button>
            {/each}
          </div>
          <p class="msg">{skipText || 'Tap a day to leave it out.'}</p>
        {:else if hint}
          <p class="msg warn">{hint.text}</p>
        {:else if guest && canGuest}
          <input class="field" type="text" maxlength="24" bind:value={guestName} disabled={busy} placeholder="Guest name (optional)" aria-label="Guest name (optional)" />
        {:else if !sel}
          <p class="msg">Drag across the hours. Drag again for a second time slot.</p>
        {:else if action.kind === 'book'}
          <p class="msg">{multi ? 'Drag the ends to adjust a slot, or tap its × to drop it.' : 'Drag the ends to adjust. Drag elsewhere to add a second slot.'}</p>
        {:else if action.kind === 'cancel'}
          <p class="msg">This is your booking. Cancel it, or tap another hour.</p>
        {/if}
      </div>

      <p class="sum">{summary}</p>

      <button class="ui-btn btn big {primary.tone}" type="button" disabled={primary.disabled} onclick={submit}>{primary.label}</button>
    {/if}
  </div>
</div>

<style>
  .sp {
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 12px;
    height: 48px;
    flex: none;
  }
  .num {
    width: 44px;
    height: 44px;
    flex: none;
    border-radius: var(--r-md);
    display: grid;
    place-items: center;
    font: 700 21px/1 var(--font-serif);
  }
  .compact .num {
    width: 40px;
    height: 40px;
    font-size: 19px;
  }
  .num.k-free,
  .num.k-away {
    background: var(--s-free);
    box-shadow: inset 0 0 0 2px var(--s-free-line);
    color: var(--s-free-num);
  }
  .num.k-away {
    outline: 2px dashed var(--s-free-line);
    outline-offset: -2px;
    box-shadow: none;
  }
  .num.k-taken,
  .num.k-fixed {
    background: var(--s-taken);
    color: var(--s-taken-ink);
    box-shadow: inset 0 0 0 1px var(--s-taken-line);
  }
  .num.k-mine {
    background: var(--s-mine);
    color: var(--s-mine-ink);
  }
  .title {
    min-width: 0;
    flex: 1;
  }
  .title h2 {
    margin: 0;
    font: 700 18px/24px var(--font-serif);
    letter-spacing: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .compact .title h2 {
    font-size: 18px;
    line-height: 22px;
  }
  .tag {
    margin-left: 8px;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--surface-2);
    box-shadow: inset 0 0 0 1px var(--line-strong);
    color: var(--ink);
    font: 700 12px/16px var(--font-sans);
    letter-spacing: 0.02em;
    vertical-align: 2px;
  }
  .day {
    font-weight: 500;
    color: var(--muted);
    font-family: var(--font-sans);
    font-size: 14px;
  }
  .title p {
    margin: 0;
    font-size: 13px;
    line-height: 18px;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .x {
    flex: none;
    width: 44px;
    height: 44px;
    margin: 0 -10px 0 -4px;
    border: 0;
    background: none;
    border-radius: var(--r-md);
    display: grid;
    place-items: center;
    cursor: pointer;
    color: var(--muted);
  }
  .x.share {
    margin: 0 -8px 0 0;
  }
  .x:hover {
    background: var(--surface-2);
    color: var(--ink);
  }
  .x svg {
    width: 18px;
    height: 18px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
  }

  .pick {
    margin-top: 28px;
    flex: none;
    --hp-h: 56px;
  }
  .compact .pick {
    margin-top: 26px;
    --hp-h: 48px;
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  /* the area under the strip never changes height */
  .lower {
    margin-top: 6px;
    height: 192px;
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .lnote {
    margin: 0;
    padding: 12px 14px;
    flex: 1;
    display: grid;
    align-items: center;
    border-radius: var(--r-md);
    background: var(--surface-2);
    color: var(--muted);
    font-size: 14px;
    line-height: 20px;
  }
  .opts {
    display: flex;
    align-items: center;
    gap: 2px;
    height: 44px;
    flex: none;
  }
  .grow {
    flex: 1;
  }
  .sw {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    cursor: pointer;
    font-size: 14px;
    font-weight: 600;
    white-space: nowrap;
  }
  .sw.off {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .sw input {
    position: absolute;
    inset: 0 auto 0 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: inherit;
  }
  .sw i {
    position: relative;
    flex: none;
    width: 40px;
    height: 24px;
    border-radius: 999px;
    background: var(--surface-2);
    box-shadow: inset 0 0 0 1.5px var(--line-strong);
    transition: background var(--dur-color);
  }
  .sw i::after {
    content: '';
    position: absolute;
    top: 4px;
    left: 4px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--line-strong);
    transition: transform var(--dur-color), background var(--dur-color);
  }
  .sw input:checked + i {
    background: var(--accent);
    box-shadow: none;
  }
  .sw input:checked + i::after {
    transform: translateX(16px);
    background: var(--on-accent);
  }
  .sw input:focus-visible + i {
    outline: 3px solid var(--focus);
    outline-offset: 2px;
  }
  .link[aria-pressed='true'] {
    text-decoration-thickness: 2px;
  }
  /* away: one day or the whole week, never a hidden switch */
  .scope {
    display: inline-flex;
    padding: 3px;
    gap: 2px;
    border-radius: 12px;
    background: var(--surface-2);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .scope button {
    height: 38px;
    padding: 0 14px;
    border: 0;
    border-radius: 9px;
    background: none;
    color: var(--muted);
    font: 600 14px/1 var(--font-sans);
    white-space: nowrap;
    cursor: pointer;
  }
  .scope button[aria-pressed='true'] {
    background: var(--accent-soft);
    color: var(--accent-soft-ink);
    box-shadow: inset 0 0 0 1.5px var(--accent);
  }
  .scope button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .scope button:focus-visible {
    outline: 3px solid var(--focus);
    outline-offset: 1px;
  }

  .info {
    flex: 1;
    min-height: 44px;
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .msg {
    margin: 0;
    font-size: 13px;
    line-height: 18px;
    color: var(--muted);
  }
  .msg.warn {
    color: var(--ink);
  }
  .msg.error {
    padding: 8px 12px;
    border-radius: var(--r-md);
    background: var(--danger-soft);
    color: var(--danger);
    font-weight: 600;
    font-size: 14px;
    line-height: 20px;
    max-height: 64px;
    overflow: auto;
  }
  .field {
    width: 100%;
    height: 44px;
    padding: 0 12px;
    background: var(--surface);
    border: 1px solid var(--line-strong);
    border-radius: var(--r-md);
    font-size: 15px;
  }
  .days {
    display: flex;
    gap: 4px;
    flex: none;
  }
  .chip {
    width: 38px;
    height: 40px;
    padding: 0;
    border: 0;
    font: inherit;
    cursor: pointer;
    border-radius: 8px;
    display: grid;
    place-items: center;
    align-content: center;
    gap: 1px;
    background: var(--surface-2);
    color: var(--muted);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .chip b {
    font: 700 12px/14px var(--font-sans);
  }
  .chip svg {
    width: 12px;
    height: 12px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .chip.ok {
    background: var(--accent-soft);
    color: var(--accent-soft-ink);
    box-shadow: inset 0 0 0 1.5px var(--accent);
  }
  .chip:not(.ok) b {
    text-decoration: line-through;
    text-decoration-thickness: 1px;
  }
  .chip:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .chip:focus-visible {
    outline: 3px solid var(--focus);
    outline-offset: 1px;
  }
  /* room for a two-line summary: "You are away: Tue 22 Dec, 10:00 to 19:00. Seat 4 opens for others." wraps on a phone */
  .compact .lower {
    height: 190px;
  }
  .sum {
    margin: 0;
    flex: none;
    height: 36px;
    display: flex;
    align-items: center;
    overflow: hidden;
    color: var(--ink);
    font: 600 13px/18px var(--font-sans);
  }
  .chip.here {
    outline: 2px solid var(--ink);
    outline-offset: 1px;
  }

  .btn.big {
    flex: none;
    display: block;
    width: 100%;
    height: 48px;
    padding: 0 16px;
    line-height: 46px;
    text-align: center;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .warn {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 0;
  }
  .warn p {
    margin: 0;
    font-size: 14px;
    line-height: 20px;
  }
  .warn-row {
    display: flex;
    gap: 8px;
  }
  .warn-row .btn {
    min-height: 48px;
    padding: 0 14px;
    white-space: nowrap;
  }
  .warn-row .btn:first-child {
    flex: 0 0 auto;
  }
  .warn-row .btn:not(:first-child),
  .warn-row .btn:only-child {
    flex: 1;
    min-width: 0;
  }
  .warn > .link {
    align-self: flex-start;
  }
</style>
