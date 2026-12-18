<script lang="ts" module>
  import { api, type StatsData } from '../lib/api';

  /** Last answer, so closing and reopening the tab does not ask the server again within a minute. */
  let memo: { day: string; at: number; data: StatsData } | null = null;
  const FRESH_MS = 60_000;

  export function forgetStats(): void {
    memo = null;
  }

  export async function loadStats(today: string, force = false): Promise<StatsData> {
    if (!force && memo && memo.day === today && Date.now() - memo.at < FRESH_MS) return memo.data;
    const data = await api.stats();
    memo = { day: today, at: Date.now(), data };
    return data;
  }
</script>

<script lang="ts">
  import { OWNER_DAY_END, OWNER_DAY_START } from '../../worker/stats';
  import { formatHour } from '../../worker/rules';
  /**
   * "You": hours, streak, level and badges, your own patterns, and when the
   * room is quiet or busy, plus the quick actions that need history (usual
   * seat, same as last week) or a file (calendar). Only the person themself
   * sees this page. It is the third tab on the phone sheet and on the desktop,
   * and it asks the server for its numbers only when it opens.
   */
  import { onMount } from 'svelte';
  import type { InsightsData } from '../lib/api';
  import { roomRhythm, slotText, MORNING_HOURS, type Suggestion } from '../lib/habits';
  import { rangeLabel } from '../lib/plan';
  import {
    badgeInfo,
    earnedCount,
    earnedText,
    hourClock,
    levelHint,
    nextBadgeHint,
    progressText,
    streakText,
    weekBars,
    weekBarsLabel,
    weekdayName
  } from '../lib/stats';
  import { BADGES, type BadgeKey } from '../../worker/stats';
  import { shortDate } from '../lib/dates';
  import BadgeIcon from './stats/BadgeIcon.svelte';
  import ColorPicker from './fighter/ColorPicker.svelte';

  let {
    today,
    isOwner,
    fixedSeat,
    releasedHours,
    suggestion,
    repeatDays,
    hasBookings,
    busy,
    compact = false,
    onUsual,
    onRepeat,
    onCalendar,
    onInstall = null,
    name,
    ownColor,
    autoColor,
    onColor
  }: {
    /** Still passed by the page for "your usual"; the numbers here come from /api/stats. */
    insights?: InsightsData | null;
    today: string;
    nowHour?: number;
    isOwner: boolean;
    fixedSeat: number | null;
    /** Hours an owner released in the week shown. */
    releasedHours: number;
    suggestion: Suggestion | null;
    repeatDays: number;
    hasBookings: boolean;
    busy: boolean;
    compact?: boolean;
    onUsual: () => void;
    onRepeat: () => void;
    onCalendar: () => void;
    /** Set when the browser offers to install the app. */
    onInstall?: (() => void) | null;
    /** The viewer's name, their chosen colour slot (null = automatic) and the automatic slot. */
    name: string;
    ownColor: number | null;
    autoColor: number;
    onColor: (slot: number | null) => void;
  } = $props();

  const NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

  let data = $state<StatsData | null>(null);
  let failed = $state(false);
  let picked = $state<BadgeKey | null>(null);

  onMount(() => {
    let alive = true;
    loadStats(today)
      .then((result) => {
        if (alive) data = result;
      })
      .catch(() => {
        if (alive) failed = true;
      });
    return () => {
      alive = false;
    };
  });

  let stats = $derived(data?.stats ?? null);
  let month = $derived(
    new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(`${today}T00:00:00Z`))
  );
  const BAR_W = 300;
  const BAR_H = 40;
  let bars = $derived(stats ? weekBars(stats.weeks, BAR_W, BAR_H) : []);
  let peakIndex = $derived(stats ? stats.weeks.findIndex((week) => week.hours === Math.max(...stats.weeks.map((entry) => entry.hours))) : -1);
  let earned = $derived(stats ? earnedCount(stats) : 0);
  let shownKey = $derived<BadgeKey | null>(picked ?? stats?.nextBadge ?? stats?.badges[0]?.key ?? null);
  let shown = $derived(stats?.badges.find((badge) => badge.key === shownKey) ?? null);
  let patterns = $derived(stats && stats.patterns.days >= 3 ? stats.patterns : null);
  let seatHint = $derived(isOwner && fixedSeat !== null ? `Seat ${fixedSeat}` : null);

  let rhythm = $derived(data ? roomRhythm(data.room.avg, data.room.samples) : null);
  /** Morning and afternoon average per weekday, whole people: the bars of the room chart. */
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / (values.length || 1);
  let roomBars = $derived(
    data && rhythm
      ? data.room.avg.map((row) => [Math.round(mean(row.slice(0, MORNING_HOURS))), Math.round(mean(row.slice(MORNING_HOURS)))])
      : []
  );
  let roomPeak = $derived(Math.max(10, ...roomBars.flat()));
  let roomLabel = $derived(
    roomBars.length === 0
      ? ''
      : `Average people in the room, morning and afternoon: ${roomBars.map((pair, index) => `${NAMES[index]} ${pair[0]} and ${pair[1]}`).join(', ')}.`
  );
  const isSlot = (slot: { weekday: number; part: string } | undefined, weekday: number, part: string) =>
    slot !== undefined && slot.weekday === weekday && slot.part === part;
  let weekdayPeak = $derived(patterns ? Math.max(1, ...patterns.weekdayDays) : 1);
</script>

<div class="you" class:compact>
  {#if (compact && (suggestion || repeatDays > 0)) || hasBookings || onInstall}
    <div class="acts">
      {#if compact && suggestion}
        <button type="button" class="ui-btn act primary" disabled={busy} onclick={onUsual}>
          <span class="l">{suggestion.moved ? 'Book a seat like your usual' : 'Book your usual'}</span>
          <span class="s">Seat {suggestion.seat} · {rangeLabel([suggestion.startHour, suggestion.endHour])}</span>
        </button>
      {/if}
      {#if compact && repeatDays > 0}
        <button type="button" class="ui-btn act" disabled={busy} onclick={onRepeat}>
          <span class="l">Same as last week</span>
          <span class="s">{repeatDays} {repeatDays === 1 ? 'day' : 'days'}</span>
        </button>
      {/if}
      {#if hasBookings}
        <button type="button" class="ui-btn act" onclick={onCalendar}>
          <span class="l">Add to calendar</span>
          <span class="s">This week's bookings</span>
        </button>
      {/if}
      {#if onInstall}
        <button type="button" class="ui-btn act" onclick={onInstall}>
          <span class="l">Install the app</span>
          <span class="s">Open Room 310 from your home screen</span>
        </button>
      {/if}
    </div>
  {/if}

  <ColorPicker {name} own={ownColor} auto={autoColor} {busy} onPick={onColor} />

  {#if !stats}
    <p class="note" role="status">{failed ? 'Your numbers are not available right now. Try again when you are online.' : 'Loading your numbers…'}</p>
    {#if !failed}
      <div class="skeleton" aria-hidden="true"><i></i><i></i><i></i></div>
    {/if}
  {:else}
    <!-- Hero: level, hours, streak -->
    <section class="hero" aria-label="Your hours and level">
      <div class="lv">
        <div class="lv-name">
          <span class="lv-no">Level {stats.level.level}</span>
          <b>{stats.level.name}</b>
        </div>
        <span class="streak" class:on={stats.streak.current > 0}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 2c1.2 3.6 6 5.8 6 11a6 6 0 0 1-12 0c0-2.3 1.2-3.8 2.4-4.8.1 2 1 3 2.1 3.2C10.3 8.4 10.2 5.2 12 2z" />
          </svg>
          {streakText(stats.streak.current)}
        </span>
      </div>
      <div
        class="level-bar"
        role="progressbar"
        aria-label="Progress to the next level"
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow={stats.level.pct}
      >
        <i style:width="{stats.level.pct}%"></i>
      </div>
      <p class="level-text">
        <span>{levelHint(stats)}</span>
        {#if stats.level.to !== null}<span>{stats.level.hours} of {stats.level.to} h</span>{/if}
      </p>

      <div class="tiles">
        <div class="tile">
          <b>{stats.week.hours}<small> h</small></b>
          <span>this week{#if stats.week.bookedAhead > 0}, {stats.week.bookedAhead} h booked ahead{/if}</span>
        </div>
        <div class="tile">
          <b>{stats.month.hours}<small> h</small></b>
          <span>{month}, {stats.month.days} {stats.month.days === 1 ? 'day' : 'days'}</span>
        </div>
        <div class="tile">
          <b>{stats.streak.best}<small> {stats.streak.best === 1 ? 'day' : 'days'}</small></b>
          <span>best streak</span>
        </div>
      </div>

      <svg class="spark" viewBox="0 0 {BAR_W} {BAR_H + 22}" role="img" aria-label={weekBarsLabel(stats.weeks)}>
        {#each bars as bar, index}
          <rect x={bar.x} y={bar.y + 10} width={bar.width} height={bar.height} rx="3" class="sb" class:now={bar.current} />
          {#if bar.hours > 0 && (bar.current || index === peakIndex)}
            <text x={bar.x + bar.width / 2} y={bar.y + 7} text-anchor="middle" class="sv">{bar.hours}</text>
          {/if}
          {#if index === 0 || bar.current}
            <text x={bar.x + (index === 0 ? 0 : bar.width)} y={BAR_H + 21} text-anchor={index === 0 ? 'start' : 'end'} class="sl">
              {bar.current ? 'This week' : shortDate(stats.weeks[0].start)}
            </text>
          {/if}
        {/each}
      </svg>
      {#if isOwner}
        <p class="cap">Your fixed seat counts like a normal day: {formatHour(OWNER_DAY_START)} to {formatHour(OWNER_DAY_END)} ({OWNER_DAY_END - OWNER_DAY_START} h) on each office day up to today, minus the hours you were away. Closed days do not count.</p>
      {/if}
    </section>

    <!-- Badges -->
    <h3 class="h">Badges <span class="count">{earned} of {stats.badges.length}</span></h3>
    {#if nextBadgeHint(stats)}<p class="hint">{nextBadgeHint(stats)}</p>{/if}
    <div class="badges" role="group" aria-label="Badges">
      {#each stats.badges as badge (badge.key)}
        {@const done = badge.earnedOn !== null}
        <button
          type="button"
          class="badge"
          class:done
          class:sel={shownKey === badge.key}
          aria-pressed={shownKey === badge.key}
          onclick={() => (picked = badge.key)}
        >
          <span class="ico">
            <BadgeIcon name={badge.key} size={22} />
            {#if !done}
              <svg class="lock" width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M7 10V8a5 5 0 0 1 10 0v2h1a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h1zm2 0h6V8a3 3 0 0 0-6 0v2z" />
              </svg>
            {/if}
          </span>
          <span class="bn">{badgeInfo(badge.key).name}</span>
          <span class="bs">{done ? earnedText(badge.earnedOn ?? '') : progressText(badge)}</span>
        </button>
      {/each}
    </div>
    {#if shown}
      <p class="detail" aria-live="polite">
        <b>{badgeInfo(shown.key).name}.</b>
        {BADGES.find((badge) => badge.key === shown.key)?.how}
        <span class="dim">{shown.earnedOn ? earnedText(shown.earnedOn) : progressText(shown)}.</span>
      </p>
    {/if}

    <!-- Patterns -->
    <h3 class="h">Your pattern</h3>
    {#if patterns}
      <div class="tiles two">
        <div class="tile">
          <b>{patterns.favouriteSeat ?? '–'}</b>
          <span>favourite seat{#if patterns.favouriteSeat !== null}, {patterns.seatDays} of {patterns.days} days{/if}</span>
        </div>
        <div class="tile">
          <b class="clock">{hourClock(patterns.arrival)}<small>to</small>{hourClock(patterns.leave)}</b>
          <span>usual arrival and leave</span>
        </div>
        <div class="tile wide">
          <div class="wd">
            <div>
              <b class="day">{patterns.favouriteWeekday === null ? '–' : weekdayName(patterns.favouriteWeekday)}</b>
              <span>favourite day, {patterns.days} days in over {stats.weeks.length} weeks</span>
            </div>
            <svg class="wbars" viewBox="0 0 70 30" role="img" aria-label={`Days in the room per weekday: ${patterns.weekdayDays.map((count, index) => `${NAMES[index]} ${count}`).join(', ')}`}>
              {#each patterns.weekdayDays as count, index}
                {@const h = count === 0 ? 2 : Math.max(4, (count / weekdayPeak) * 26)}
                <rect x={index * 14 + 1} y={28 - h} width="10" height={h} rx="2.5" class="wb" class:top={index === patterns.favouriteWeekday} />
              {/each}
            </svg>
          </div>
        </div>
      </div>
    {:else if isOwner && seatHint}
      <p class="note">{seatHint} is yours. {releasedHours} {releasedHours === 1 ? 'hour' : 'hours'} away this week. Your pattern appears after three days in the room.</p>
    {:else}
      <p class="note">Your pattern appears after three days in the room.</p>
    {/if}

    <!-- Room rhythm -->
    <h3 class="h">When to come in</h3>
    {#if rhythm}
      <p class="tip"><b>Quietest:</b> {slotText(rhythm.quietest)}.</p>
      <p class="tip"><b>Busiest:</b> {slotText(rhythm.busiest)}.</p>
      <svg class="chart" viewBox="0 0 240 78" role="img" aria-label={roomLabel}>
        {#each roomBars as pair, index}
          <g>
            {#each pair as value, part}
              {@const h = Math.max(3, (value / roomPeak) * 40)}
              {@const x = index * 48 + 7 + part * 17}
              {@const kind = part === 0 ? 'morning' : 'afternoon'}
              <rect
                {x}
                y={52 - h}
                width="15"
                height={h}
                rx="4"
                class="bar"
                class:hi={isSlot(rhythm.busiest, index, kind)}
                class:lo={isSlot(rhythm.quietest, index, kind)}
              />
              {#if isSlot(rhythm.busiest, index, kind) || isSlot(rhythm.quietest, index, kind)}
                <text x={x + 7.5} y={48 - h} text-anchor="middle" class="val">{value}</text>
              {/if}
            {/each}
            <text x={index * 48 + 24} y="70" text-anchor="middle">{NAMES[index]}</text>
          </g>
        {/each}
      </svg>
      <p class="note">Average people in the room: morning (left bar) and afternoon (right bar) of each weekday.</p>
    {:else}
      <p class="note">Quiet and busy times appear once the room has two weeks of history.</p>
    {/if}
  {/if}
</div>

<style>
  .you {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .acts {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
    margin-bottom: 4px;
  }
  /* an odd button out takes the whole row */
  .acts .act:last-child:nth-child(odd) {
    grid-column: 1 / -1;
  }
  .acts .act {
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 0;
    min-height: 48px;
    padding: 6px 12px;
    text-align: left;
  }
  .acts .act .l {
    font-weight: 700;
    font-size: 13px;
    line-height: 17px;
  }
  .acts .act .s {
    font-weight: 400;
    font-size: 12px;
    line-height: 15px;
    opacity: 0.85;
  }
  .h {
    margin: 8px 0 0;
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    font: 700 11px/14px var(--font-sans);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .h .count {
    letter-spacing: 0;
    text-transform: none;
    font-weight: 600;
  }
  .skeleton {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }
  .skeleton i {
    height: 64px;
    border-radius: 12px;
    background: var(--surface-2);
  }

  /* hero */
  .hero {
    border-radius: 16px;
    background: var(--accent-soft);
    padding: 12px 12px 10px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    color: var(--accent-soft-ink);
  }
  .lv {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }
  .lv-name {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .lv-no {
    font: 700 10px/12px var(--font-sans);
    letter-spacing: 0.1em;
    text-transform: uppercase;
    opacity: 0.8;
  }
  .lv-name b {
    font: 700 24px/28px var(--font-serif);
    color: var(--ink);
  }
  .streak {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 10px;
    border-radius: 999px;
    background: var(--surface);
    color: var(--muted);
    font: 600 12px/16px var(--font-sans);
    white-space: nowrap;
  }
  .streak.on {
    color: var(--accent-soft-ink);
  }
  .level-bar {
    height: 8px;
    border-radius: 999px;
    background: var(--surface);
    overflow: hidden;
  }
  .level-bar i {
    display: block;
    height: 100%;
    min-width: 4px;
    border-radius: 999px;
    background: var(--accent);
    transition: width var(--dur-tabs) var(--ease-standard);
  }
  .level-text {
    margin: -2px 0 0;
    display: flex;
    justify-content: space-between;
    gap: 8px;
    font: 500 12px/16px var(--font-sans);
    color: var(--ink);
  }
  .level-text span:last-child {
    color: var(--muted);
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }
  .tiles.two {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .tile {
    border-radius: 12px;
    background: var(--surface);
    padding: 7px 10px 8px;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .tile.wide {
    grid-column: 1 / -1;
  }
  .tile b {
    font: 700 24px/28px var(--font-serif);
    color: var(--ink);
  }
  .tile b small {
    margin-left: 3px;
    font: 600 12px/16px var(--font-sans);
    color: var(--muted);
  }
  .tile b.clock small {
    margin: 0 5px;
  }
  .tile b.clock {
    font-size: 19px;
    line-height: 28px;
    white-space: nowrap;
  }
  .tile b.day {
    font-size: 20px;
  }
  .tile span {
    font-size: 11.5px;
    line-height: 14px;
    color: var(--muted);
  }
  .tiles.two .tile {
    background: var(--surface-2);
  }
  .spark {
    width: 100%;
    height: auto;
    font-family: var(--font-sans);
  }
  .spark .sb {
    fill: var(--accent);
    opacity: 0.35;
  }
  .spark .sb.now {
    opacity: 1;
  }
  .spark text {
    font-size: 10px;
    fill: var(--muted);
  }
  .spark text.sv {
    fill: var(--ink);
    font-weight: 700;
  }
  .cap {
    margin: -4px 0 0;
    font-size: 11.5px;
    line-height: 15px;
    color: var(--muted);
  }

  /* badges */
  .hint {
    margin: -4px 0 0;
    font-size: 13px;
    line-height: 17px;
    color: var(--accent-soft-ink);
    font-weight: 600;
  }
  .badges {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }
  .badge {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    min-height: 44px;
    padding: 8px 4px 7px;
    border: 1px dashed var(--line-strong);
    border-radius: 12px;
    background: transparent;
    color: var(--muted);
    font-family: var(--font-sans);
    cursor: pointer;
    text-align: center;
    transition:
      background-color var(--dur-color) var(--ease-standard),
      border-color var(--dur-color) var(--ease-standard);
  }
  .badge.done {
    border-style: solid;
    border-color: var(--line);
    background: var(--surface-2);
    color: var(--ink);
  }
  .badge.sel {
    border-color: var(--accent);
    border-style: solid;
    box-shadow: 0 0 0 1px var(--accent) inset;
  }
  .badge:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }
  .ico {
    position: relative;
    display: grid;
    place-items: center;
    width: 38px;
    height: 38px;
    border-radius: 50%;
    background: var(--surface-2);
    color: var(--muted);
  }
  .badge.done .ico {
    background: var(--accent);
    color: var(--on-accent);
  }
  .lock {
    position: absolute;
    right: -2px;
    bottom: -1px;
    padding: 2px;
    border-radius: 50%;
    background: var(--surface);
    box-sizing: content-box;
    color: var(--muted);
  }
  .bn {
    font: 700 12px/15px var(--font-sans);
  }
  .bs {
    font: 400 11px/14px var(--font-sans);
    color: var(--muted);
  }
  .detail {
    margin: 0;
    padding: 8px 10px;
    border-radius: 12px;
    background: var(--surface-2);
    font-size: 13px;
    line-height: 18px;
  }
  .detail .dim {
    color: var(--muted);
  }

  /* patterns and room */
  .wd {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
  }
  .wd > div:first-child {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .wbars {
    width: 70px;
    height: 30px;
    flex: none;
  }
  .wb {
    fill: var(--h4);
  }
  .wb.top {
    fill: var(--h9);
  }
  .tip,
  .note {
    margin: 0;
    font-size: 14px;
    line-height: 19px;
  }
  .note {
    color: var(--muted);
    font-size: 13px;
    line-height: 18px;
  }
  .chart {
    width: 100%;
    max-width: 320px;
    height: auto;
    margin: 2px 0;
    font-family: var(--font-sans);
  }
  .chart .bar {
    fill: var(--h4);
  }
  .chart .bar.hi {
    fill: var(--h9);
  }
  .chart .bar.lo {
    fill: var(--h2);
    stroke: var(--line-strong);
    stroke-width: 1px;
  }
  .chart text {
    font-size: 11px;
    fill: var(--muted);
  }
  .chart text.val {
    fill: var(--ink);
    font-weight: 700;
  }
</style>
