<script lang="ts">
  /**
   * The night screen: dimmed, no 3D. Outside the office hours, on weekends and
   * on closed days it shows the time and the next open day's bookings.
   */
  import type { Phase, RosterEntry } from './summary';

  let {
    clockLabel,
    day,
    phase,
    closedNote,
    tomorrow,
    tomorrowName,
    roster,
    longDateOf,
    hoursOf,
    offline
  }: {
    clockLabel: string;
    day: string;
    phase: Phase;
    closedNote: string | null;
    tomorrow: string | null;
    tomorrowName: string;
    roster: RosterEntry[];
    longDateOf: (date: string) => string;
    hoursOf: (start: number, end: number) => string;
    offline: boolean;
  } = $props();

  let headline = $derived(
    closedNote
      ? `Closed · ${closedNote}`
      : phase === 'before'
        ? 'Opening at 07:00'
        : phase === 'after'
          ? 'The office is closed for today'
          : 'The office is closed today'
  );
  let people = $derived(new Set(roster.map((entry) => entry.name)).size);
  let shown = $derived(roster.slice(0, 11));
</script>

<main class="night">
  <section class="left">
    <p class="time" aria-label="Time">{clockLabel}</p>
    <p class="date">{day}</p>
    <p class="headline">{headline}</p>
    <svg class="moon" viewBox="0 0 120 120" aria-hidden="true">
      <path d="M78 14a46 46 0 1 0 28 76A38 38 0 0 1 78 14Z" fill="currentColor" />
      <circle cx="104" cy="28" r="2.4" fill="currentColor" />
      <circle cx="92" cy="50" r="1.8" fill="currentColor" />
      <circle cx="108" cy="58" r="2" fill="currentColor" />
    </svg>
  </section>

  <section class="right" aria-label="Next open day">
    {#if tomorrow}
      <h1>{tomorrowName}</h1>
      <p class="sub">
        {longDateOf(tomorrow).replace(/^\S+ /, "")} · {people}
        {people === 1 ? 'person' : 'people'} in
      </p>
      {#if roster.length === 0}
        <p class="empty">Nobody has a seat yet.</p>
      {:else}
        <ul>
          {#each shown as entry (`${entry.seat}-${entry.name}-${entry.startHour}`)}
            <li>
              <span class="seat">{entry.seat}</span>
              <span class="name">{entry.name}</span>
              <span class="hours">{hoursOf(entry.startHour, entry.endHour)}</span>
            </li>
          {/each}
        </ul>
        {#if roster.length > shown.length}<p class="more">and {roster.length - shown.length} more</p>{/if}
      {/if}
    {:else}
      <h1>See you soon</h1>
      <p class="sub">No open day in the next two weeks.</p>
    {/if}
  </section>
  {#if offline}<span class="offline" role="status">offline</span>{/if}
</main>

<style>
  .night {
    --u: min(calc(100vw / 1024), calc(100vh / 768));
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) calc(var(--u) * 460);
    gap: calc(var(--u) * 28);
    box-sizing: border-box;
    width: 100vw;
    height: 100vh;
    padding: calc(var(--u) * 40) calc(var(--u) * 40);
    background: radial-gradient(120% 90% at 20% 10%, #2b1519 0%, #170c0f 70%);
    color: #d8c9c6;
  }

  .left {
    position: relative;
    display: flex;
    flex-direction: column;
    justify-content: center;
    min-width: 0;
  }

  .time {
    margin: 0;
    color: #e9dcd8;
    font-size: calc(var(--u) * 150);
    font-variant-numeric: tabular-nums;
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1;
  }

  .date {
    margin: calc(var(--u) * 10) 0 0;
    font-size: calc(var(--u) * 40);
    font-weight: 700;
  }

  .headline {
    margin: calc(var(--u) * 26) 0 0;
    color: #e08a9b;
    font-size: calc(var(--u) * 32);
    font-weight: 700;
    line-height: 1.25;
  }

  .moon {
    position: absolute;
    right: calc(var(--u) * 8);
    top: calc(var(--u) * 8);
    width: calc(var(--u) * 110);
    color: #5b3a40;
  }

  .right {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    min-width: 0;
    padding: calc(var(--u) * 24) calc(var(--u) * 26);
    background: rgba(255, 255, 255, 0.05);
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-radius: calc(var(--u) * 22);
  }

  h1 {
    margin: 0;
    color: #efe3df;
    font-size: calc(var(--u) * 52);
    font-weight: 800;
    line-height: 1.05;
  }

  .sub {
    margin: calc(var(--u) * 6) 0 calc(var(--u) * 16);
    color: #b3a29f;
    font-size: calc(var(--u) * 24);
    font-weight: 600;
  }

  ul {
    display: flex;
    flex-direction: column;
    gap: calc(var(--u) * 7);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: grid;
    grid-template-columns: calc(var(--u) * 40) minmax(0, 1fr) auto;
    align-items: center;
    gap: calc(var(--u) * 12);
    font-size: calc(var(--u) * 29);
    font-weight: 700;
  }

  .seat {
    display: inline-grid;
    place-items: center;
    height: calc(var(--u) * 36);
    border-radius: calc(var(--u) * 10);
    background: rgba(224, 138, 155, 0.2);
    color: #f0b3c0;
    font-size: calc(var(--u) * 22);
    font-weight: 800;
  }

  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hours {
    color: #b3a29f;
    font-size: calc(var(--u) * 24);
    font-variant-numeric: tabular-nums;
    font-weight: 600;
  }

  .empty,
  .more {
    margin: calc(var(--u) * 10) 0 0;
    color: #b3a29f;
    font-size: calc(var(--u) * 26);
  }

  .offline {
    position: absolute;
    right: calc(var(--u) * 20);
    bottom: calc(var(--u) * 8);
    color: #7d6b68;
    font-size: calc(var(--u) * 16);
  }
</style>
