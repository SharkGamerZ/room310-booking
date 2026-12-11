<script lang="ts">
  /**
   * Who is in, and a way to find one person. Each row says where a person sits
   * at the hour shown; pressing a row highlights them on the map and opens
   * their week, one row per day.
   */
  import { dayNumber, mediumDate, weekdayShort } from '../lib/dates';
  import { colorOverridesOf, colorSlot, initials } from '../lib/people-colors';
  import { PLAN_FIRST_HOUR, PLAN_HOURS, hourLabel, pad2 } from '../lib/plan';
  import { peopleOnDay, personWeek, statusLine } from '../lib/presence';
  import type { BadgesData, WeekData } from '../lib/api';
  import { badgeInfo } from '../lib/stats';
  import BadgeIcon from './stats/BadgeIcon.svelte';

  let {
    week,
    date,
    hour,
    viewerId,
    focusId,
    badges = null,
    compact = false,
    title = true,
    onFocus,
    onGo
  }: {
    week: WeekData;
    date: string;
    hour: number;
    viewerId: string;
    focusId: string | null;
    /** Level and earned badges per person (GET /api/badges), loaded once when the tab opens. */
    badges?: BadgesData['people'] | null;
    compact?: boolean;
    /** The "Who is in" heading: off when a tab already says it. */
    title?: boolean;
    onFocus: (personId: string | null) => void;
    onGo: (date: string, hour: number) => void;
  } = $props();

  /** Colours people chose for themselves; the rest keep the automatic one. */
  let colors = $derived(colorOverridesOf(week.people));

  let query = $state('');
  let search = $state<HTMLInputElement | null>(null);

  let list = $derived(peopleOnDay(week, date, hour, viewerId));
  let shown = $derived.by(() => {
    const needle = query.trim().toLowerCase();
    return needle === '' ? list : list.filter((entry) => entry.name.toLowerCase().includes(needle));
  });
  let inCount = $derived(list.filter((entry) => entry.state === 'in').length);
  let focused = $derived(focusId ? (list.find((entry) => entry.personId === focusId) ?? null) : null);
  let schedule = $derived(focused ? personWeek(week, focused.personId) : []);

  export function focusSearch(): void {
    search?.scrollIntoView({ block: 'center', behavior: 'auto' });
    search?.focus();
  }

  function toggle(personId: string): void {
    onFocus(focusId === personId ? null : personId);
  }

  function segmentLabel(entryDate: string, seat: number, start: number, end: number): string {
    return `${mediumDate(entryDate)}: seat ${seat}, ${hourLabel(start)} to ${hourLabel(end)}`;
  }
</script>

<div class="pp" class:compact>
  <div class="head">
    {#if !compact && title}<h2 class="title">Who is in</h2>{/if}
    <p class="sub"><b>{inCount}</b> in at {hourLabel(hour)} · {weekdayShort(date)} {dayNumber(date)}</p>
  </div>

  <label class="find">
    <svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="8" cy="8" r="5" /><path d="M12 12l4 4" /></svg>
    <input
      bind:this={search}
      type="search"
      placeholder="Find a person"
      aria-label="Find a person"
      autocomplete="off"
      bind:value={query}
      onkeydown={(event) => {
        if (event.key === 'Escape' && query !== '') {
          event.stopPropagation();
          query = '';
        }
      }}
    />
  </label>

  {#if shown.length === 0}
    <p class="none">Nobody called “{query.trim()}”.</p>
  {:else}
    <ul class="list">
      {#each shown as entry (entry.personId)}
        <li>
          <button
            type="button"
            class="row s-{entry.state}"
            class:on={focusId === entry.personId}
            aria-pressed={focusId === entry.personId}
            onclick={() => toggle(entry.personId)}
          >
            <span class="av" class:in={entry.state === 'in'} style:background={`var(--pc${colorSlot(entry.name, colors)})`} aria-hidden="true">{initials(entry.name)}</span>
            <span class="who"><span class="nm"><b>{entry.me ? `${entry.name} (you)` : entry.name}</b>{#if badges?.[entry.personId]?.badges.length}{@const earned = badges[entry.personId].badges}<span class="bdg" title={earned.map((key) => badgeInfo(key).name).join(', ')} aria-label={`Badges: ${earned.map((key) => badgeInfo(key).name).join(', ')}`}>{#each earned.slice(0, 2) as key (key)}<BadgeIcon name={key} size={15} />{/each}{#if earned.length > 2}<em>+{earned.length - 2}</em>{/if}</span>{/if}</span><small>{statusLine(entry)}</small></span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}

  {#if focused}
    <section class="week" aria-label={`${focused.name}, this week`}>
      <div class="wh">
        <h3>{focused.me ? 'Your week' : `${focused.name}'s week`}</h3>
        <button type="button" class="ui-link" onclick={() => onFocus(null)}>Clear</button>
      </div>
      <ul>
        {#each schedule as day}
          <li>
            <button
              type="button"
              class="drow"
              class:sel={day.date === date}
              disabled={day.segments.length === 0}
              onclick={() => day.segments[0] && onGo(day.date, day.segments[0].startHour)}
              aria-label={day.segments.length === 0
                ? `${mediumDate(day.date)}: not in`
                : day.segments.map((segment) => segmentLabel(day.date, segment.seat, segment.startHour, segment.endHour)).join('; ')}
            >
              <span class="dn">{weekdayShort(day.date)} {dayNumber(day.date)}</span>
              <span class="bar" aria-hidden="true">
                {#each PLAN_HOURS as h}
                  {@const here = day.segments.some((segment) => segment.startHour <= h && h < segment.endHour)}
                  <i class:on={here} class:now={day.date === date && h === hour} style:background={here ? `var(--pc${colorSlot(focused.name, colors)})` : undefined}></i>
                {/each}
              </span>
              <span class="seat">
                {#if day.segments.length === 0}—{:else}{[...new Set(day.segments.map((segment) => segment.seat))].map((seat) => `${seat}`).join(', ')}{/if}
              </span>
            </button>
          </li>
        {/each}
      </ul>
      <p class="axis" aria-hidden="true"><span></span><span class="ax"><i>{pad2(PLAN_FIRST_HOUR)}</i><i>{pad2(PLAN_FIRST_HOUR + 6)}</i><i>{pad2(PLAN_FIRST_HOUR + 12)}</i></span><span></span></p>
    </section>
  {/if}
</div>

<style>
  .pp {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-height: 0;
  }
  .head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }
  .title {
    margin: 0;
    font: 700 18px/24px var(--font-serif);
    letter-spacing: 0;
  }
  .sub {
    margin: 0;
    font-size: 13px;
    line-height: 18px;
    color: var(--muted);
  }
  .sub b {
    color: var(--ink);
  }
  .find {
    position: relative;
    display: block;
  }
  .find svg {
    position: absolute;
    left: 12px;
    top: 50%;
    width: 16px;
    height: 16px;
    margin-top: -8px;
    fill: none;
    stroke: var(--muted);
    stroke-width: 1.8;
    stroke-linecap: round;
    pointer-events: none;
  }
  .find input {
    width: 100%;
    height: 44px;
    padding: 0 12px 0 36px;
    border-radius: var(--r-md);
    border: 1px solid var(--line-strong);
    background: var(--surface-2);
    color: var(--ink);
    font: 500 15px/20px var(--font-sans);
  }
  .find input::placeholder {
    color: var(--muted);
  }
  .find input:focus-visible {
    outline: 3px solid var(--focus);
    outline-offset: 2px;
  }
  .none {
    margin: 4px 0;
    color: var(--muted);
    font-size: 14px;
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px 10px;
  }
  .compact .list {
    grid-template-columns: minmax(0, 1fr);
    gap: 4px;
  }
  .row {
    width: 100%;
    min-height: 52px;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 10px 6px 8px;
    border-radius: var(--r-md);
    border: 1px solid transparent;
    background: transparent;
    color: var(--ink);
    text-align: left;
    cursor: pointer;
    font: inherit;
    transition: background var(--dur-color), border-color var(--dur-color);
  }
  .row:hover {
    background: var(--surface-2);
  }
  .row.on {
    background: var(--accent-soft);
    border-color: var(--accent);
  }
  .av {
    flex: none;
    width: 34px;
    height: 34px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    color: var(--pc-ink);
    font: 700 13px/1 var(--font-sans);
    letter-spacing: 0.02em;
    box-shadow: 0 0 0 2px var(--surface);
  }
  .av.in {
    box-shadow: 0 0 0 2px var(--surface), 0 0 0 4px var(--success);
  }
  .who {
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .nm {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .bdg {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 3px;
    color: var(--gold-ink);
  }
  .bdg em {
    font: 700 11px/1 var(--font-sans);
    font-style: normal;
  }
  .who b {
    font-weight: 650;
    font-size: 15px;
    line-height: 19px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .who small {
    font-size: 13px;
    line-height: 16px;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* Not in right now: less colour, same lightness, so the initials keep their contrast. */
  .s-out .av,
  .s-earlier .av {
    filter: grayscale(0.6);
  }
  .week {
    margin-top: 2px;
    padding-top: 10px;
    border-top: 1px solid var(--line);
  }
  .wh {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .wh h3 {
    margin: 0;
    font: 700 16px/22px var(--font-serif);
  }
  .week ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .drow {
    width: 100%;
    min-height: 44px;
    display: grid;
    grid-template-columns: 58px minmax(0, 1fr) 36px;
    align-items: center;
    gap: 10px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--r-md);
    background: transparent;
    color: var(--ink);
    cursor: pointer;
    font: inherit;
    text-align: left;
  }
  .drow:hover:not(:disabled) {
    background: var(--surface-2);
  }
  .drow.sel {
    background: var(--surface-2);
  }
  .drow:disabled {
    cursor: default;
    color: var(--muted);
  }
  .dn {
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
  }
  .bar {
    display: grid;
    grid-template-columns: repeat(12, 1fr);
    gap: 2px;
    height: 14px;
  }
  .bar i {
    border-radius: 3px;
    background: var(--surface-2);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .bar i.on {
    box-shadow: none;
  }
  .bar i.now {
    box-shadow: 0 0 0 2px var(--ink);
    position: relative;
  }
  .seat {
    text-align: right;
    font: 700 15px/18px var(--font-serif);
  }
  .axis {
    display: grid;
    grid-template-columns: 58px minmax(0, 1fr) 36px;
    margin: 0;
    padding: 0 8px;
    font-size: 11px;
    line-height: 14px;
    color: var(--muted);
  }
  .ax {
    display: flex;
    justify-content: space-between;
  }
  .ax i {
    font-style: normal;
  }
  .compact .axis {
    display: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .row {
      transition: none;
    }
  }
</style>
