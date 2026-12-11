<script lang="ts">
  import { DAY_END_HOUR } from '../../worker/rules';
  import { dayNumber, weekdayShort } from '../lib/dates';
  import { shortRange, type MyDay } from '../lib/plan';

  /**
   * One quiet line about the viewer's own day. Booking, cancelling and "I'm
   * away" all live on the seat itself (one control each), so the only buttons
   * here open that seat, or find one.
   */
  let {
    info,
    date,
    today,
    nowHour,
    compact,
    onOpenSeat,
    onFindSeat,
    hasBookings = false,
    closed = false,
    closedLabel = null,
    onCalendar
  }: {
    info: MyDay;
    date: string;
    today: string;
    nowHour: number;
    compact: boolean;
    onOpenSeat: (seat: number) => void;
    onFindSeat: () => void;
    hasBookings?: boolean;
    /** The office is closed on this day: no "Find a seat". */
    closed?: boolean;
    /** Why it is closed (a holiday name), for the closed line. */
    closedLabel?: string | null;
    onCalendar?: () => void;
  } = $props();

  let isToday = $derived(date === today);
  let dayText = $derived(isToday ? 'Today' : `${weekdayShort(date)} ${dayNumber(date)}`);
  let open = $derived(!closed && (date > today || (isToday && nowHour < DAY_END_HOUR)));
</script>

<div class="md" class:compact>
  {#if !compact}<h2 class="md-title">My day</h2>{/if}
  <p class="md-line">
    {#if info.kind === 'booked'}
      <span class="md-text"><b>{dayText}:</b> seat {info.seat}, {info.ranges.map(shortRange).join(', ')}</span>
      <span class="md-acts">
        <button type="button" class="ui-btn" onclick={() => onOpenSeat(info.seat)}>Open seat</button>
      </span>
    {:else if info.kind === 'owner'}
      <span class="md-text">
        <b>{dayText}: seat {info.seat} is yours</b>{#if info.awayRanges.length}<span class="md-sub">&nbsp;· released {info.awayRanges.map(shortRange).join(', ')}</span>{/if}
      </span>
      <span class="md-acts">
        <button type="button" class="ui-btn" onclick={() => onOpenSeat(info.seat)}>Open seat</button>
      </span>
    {:else if closed}
      <span class="md-text"><b>{dayText}: closed</b>{#if closedLabel}<span class="md-sub">&nbsp;· {closedLabel}</span>{/if}</span>
    {:else}
      <span class="md-text"><b>No seat {isToday ? 'today' : `on ${dayText}`}</b></span>
      <span class="md-acts">
        {#if open}<button type="button" class="ui-btn primary" onclick={onFindSeat}>Find a seat</button>{/if}
      </span>
    {/if}
  </p>
  {#if !compact && hasBookings}
    <p class="md-extra">
      {#if onCalendar}
        <button type="button" class="ui-btn" onclick={onCalendar} title="Download this week's bookings as a calendar file">Add to calendar</button>
      {/if}
    </p>
  {/if}
</div>

<style>
  .md-title {
    margin: 0 0 4px;
    font: 700 18px/24px var(--font-serif);
    letter-spacing: 0;
  }
  .md-line {
    margin: 0;
    min-height: 44px;
    display: flex;
    align-items: center;
    gap: 6px 12px;
    flex-wrap: wrap;
    font-size: 15px;
    line-height: 20px;
  }
  .md-text {
    flex: 1 1 auto;
    min-width: 0;
  }
  .md-text b {
    font-weight: 700;
  }
  .md-sub {
    color: var(--muted);
  }
  .md-acts {
    display: flex;
    gap: 6px;
    flex: none;
  }
  .md-extra {
    margin: 6px 0 0;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .compact .md-line {
    flex-wrap: nowrap;
    font-size: 13px;
    line-height: 16px;
    gap: 6px;
  }
  .compact .md-text {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .compact .ui-btn {
    padding: 0 12px;
  }
</style>
