<script lang="ts">
  /**
   * The office display: pairing, live data, the day screen and the night screen.
   * Read-only. The 3D room is its own component (TvRoom) and exists only while
   * the office is open; at night nothing renders, so the Pi's GPU rests.
   */
  import { onMount } from 'svelte';
  import { startLiveUpdates } from '../lib/live';
  import { DAY_END_HOUR, DAY_START_HOUR } from '../../worker/rules';
  import {
    clockText,
    DisplayClock,
    longDate,
    parseAtOverride,
    romeNow,
    relativeDay
  } from './clock';
  import {
    asWeek,
    closedLabel,
    dayEvents,
    dayRoster,
    freeSeatCount,
    hoursText,
    nextOpenDay,
    phaseAt,
    whoIsIn,
    type TvData
  } from './summary';
  import TvPair from './TvPair.svelte';
  import TvRoom from './TvRoom.svelte';
  import TvNight from './TvNight.svelte';

  type Stage = 'boot' | 'pair' | 'run';

  /** Fetch the data at least this often even when the version counter stays quiet. */
  const REFRESH_MS = 5 * 60 * 1000;
  /** Poll pace: 10 s by day (the version counter is one cheap row), a minute at night. */
  const DAY_POLL_MS = 10_000;
  const NIGHT_POLL_MS = 60_000;
  /** The page reloads itself once a day in this Rome hour, when it has been up for a while. */
  const RELOAD_HOUR = 4;
  const RELOAD_MIN_UPTIME_MS = 3 * 3600 * 1000;

  const params = new URLSearchParams(window.location.search);
  const clock = new DisplayClock();
  const pinned = parseAtOverride(params.get('at'));
  if (pinned !== null) clock.pinTo(pinned);

  let stage = $state<Stage>('boot');
  let data = $state<TvData | null>(null);
  let offline = $state(false);
  let nowMs = $state(clock.now());
  let stopLive: (() => void) | null = null;
  let pace = 0;
  let fetching = false;

  let now = $derived(romeNow(nowMs));
  let date = $derived(now.date);
  let phase = $derived(data ? phaseAt(data, date, now.hour) : 'closed');
  let week = $derived(data ? asWeek(data) : null);
  let hourInt = $derived(Math.min(DAY_END_HOUR - 1, Math.max(DAY_START_HOUR, now.hour)));
  let present = $derived(week ? whoIsIn(week, date, hourInt) : []);
  let free = $derived(week ? freeSeatCount(week, date, hourInt) : 0);
  let events = $derived(week ? dayEvents(week, date, hourInt).slice(0, 4) : []);
  let tomorrow = $derived(
    data && phase !== 'open' ? nextOpenDay(data, date, now.hour) : null
  );
  let roster = $derived(week && tomorrow ? dayRoster(week, tomorrow) : []);
  let closedNote = $derived(data ? closedLabel(data, date) : null);

  async function loadData(): Promise<void> {
    if (fetching) return;
    fetching = true;
    try {
      const response = await fetch('/api/tv/data', { credentials: 'same-origin', cache: 'no-store' });
      if (response.status === 401) {
        stopPolling();
        data = null;
        stage = 'pair';
        return;
      }
      if (!response.ok) throw new Error(`data ${response.status}`);
      const body = (await response.json()) as TvData;
      // The test override keeps its own clock; otherwise follow the server.
      if (pinned === null) clock.syncTo(body.serverTime);
      data = body;
      offline = false;
      stage = 'run';
      ensurePolling();
    } catch {
      offline = true;
      // Keep showing the last data; the next poll tries again.
      if (stage === 'boot') {
        stage = 'run';
        ensurePolling();
      }
    } finally {
      fetching = false;
    }
  }

  function stopPolling(): void {
    stopLive?.();
    stopLive = null;
    pace = 0;
  }

  /** (Re)start the version poll at the pace the phase wants. */
  function ensurePolling(): void {
    const wanted = phase === 'open' ? DAY_POLL_MS : NIGHT_POLL_MS;
    if (stopLive && pace === wanted) return;
    stopLive?.();
    pace = wanted;
    stopLive = startLiveUpdates(() => void loadData(), {
      intervalMs: wanted,
      idleIntervalMs: wanted,
      idleAfterMs: 24 * 3600 * 1000,
      // A wall display runs all day: 12 h at one poll per 10 s is 4 320, far under the cap.
      maxPollsPerDay: 20_000
    });
  }

  onMount(() => {
    void loadData();
    const second = setInterval(() => {
      nowMs = clock.now();
    }, 1000);
    const refresh = setInterval(() => void loadData(), REFRESH_MS);
    const daily = setInterval(() => {
      const uptime = performance.now();
      if (uptime > RELOAD_MIN_UPTIME_MS && romeNow(clock.now()).hour === RELOAD_HOUR) {
        window.location.reload();
      }
    }, 60_000);
    return () => {
      clearInterval(second);
      clearInterval(refresh);
      clearInterval(daily);
      stopPolling();
    };
  });

  // Day and night poll at different paces.
  $effect(() => {
    void phase;
    if (stage === 'run') ensurePolling();
  });

  function paired(): void {
    stage = 'boot';
    void loadData();
  }

  let day = $derived(longDate(date));
  let clockLabel = $derived(clockText(now));
  /** "Today" before opening, "Tomorrow" the next day, else the weekday's own name. */
  let tomorrowName = $derived(tomorrow ? relativeDay(date, tomorrow) : '');
</script>

<div class="tv" data-phase={phase} data-stage={stage}>
  {#if stage === 'pair'}
    <TvPair onPaired={paired} />
  {:else if stage === 'boot'}
    <div class="tv-boot" role="status">Room 310</div>
  {:else if data && week}
    {#if phase === 'open'}
      <main class="tv-day">
        <section class="tv-stage" aria-label="Room 310">
          <TvRoom {week} {date} hourFloat={now.hourFloat} {hourInt} minuteOfDay={now.minuteOfDay} />
          <p class="tv-brand">Room 310</p>
        </section>

        <section class="tv-next" aria-label="Next today">
          <h2>Next today</h2>
          {#if events.length === 0}
            <p class="tv-next-empty">Nobody else comes or goes today.</p>
          {:else}
            <ul>
              {#each events as event (`${event.hour}-${event.kind}-${event.seat}`)}
                <li class={event.kind}>
                  <span class="when">{String(event.hour).padStart(2, '0')}:00</span>
                  <span class="tag">{event.kind === 'arrives' ? 'IN' : 'OUT'}</span>
                  <span class="who" title={`seat ${event.seat}`}>{event.name}</span>
                </li>
              {/each}
            </ul>
          {/if}
        </section>

        <aside class="tv-side">
          <section class="tv-clock">
            <p class="time" aria-label="Time">{clockLabel}</p>
            <p class="date">{day}</p>
          </section>

          <section class="tv-free" class:none={free === 0}>
            <p class="number">{free}</p>
            <p class="label">free seat{free === 1 ? '' : 's'}<span>of 10</span></p>
          </section>

          <section class="tv-in" class:dense={present.length > 7}>
            <h2>In now</h2>
            {#if present.length === 0}
              <p class="empty">Nobody yet.</p>
            {:else}
              <ul>
                {#each present as person (person.seat)}
                  <li>
                    <span class="seat">{person.seat}</span>
                    <span class="name">{person.name}</span>
                  </li>
                {/each}
              </ul>
            {/if}
          </section>
        </aside>
        {#if offline}<span class="tv-offline" role="status">offline</span>{/if}
      </main>
    {:else}
      <TvNight
        {clockLabel}
        {day}
        {phase}
        {closedNote}
        {tomorrow}
        {tomorrowName}
        {roster}
        longDateOf={longDate}
        hoursOf={hoursText}
        {offline}
      />
    {/if}
  {/if}
</div>

<style>
  .tv {
    --u: min(calc(100vw / 1024), calc(100vh / 768));
    width: 100vw;
    height: 100vh;
    font-family: var(--font-sans);
    color: var(--ink);
    background: var(--page);
  }

  .tv-boot {
    display: grid;
    place-items: center;
    height: 100%;
    font-size: calc(var(--u) * 56);
    font-weight: 800;
    color: var(--accent);
  }

  /* ---- day screen ---------------------------------------------------- */
  .tv-day {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) calc(var(--u) * 336);
    grid-template-rows: minmax(0, 1fr) auto;
    gap: calc(var(--u) * 14);
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    padding: calc(var(--u) * 14);
  }

  .tv-stage {
    position: relative;
    grid-column: 1;
    grid-row: 1;
    min-height: 0;
    overflow: hidden;
    background: #c7c9c3;
    border-radius: calc(var(--u) * 18);
    box-shadow: var(--shadow-card);
  }

  .tv-brand {
    position: absolute;
    top: calc(var(--u) * 12);
    left: calc(var(--u) * 14);
    margin: 0;
    padding: calc(var(--u) * 5) calc(var(--u) * 16);
    background: var(--accent);
    border-radius: calc(var(--u) * 999);
    color: var(--on-accent);
    font-size: calc(var(--u) * 24);
    font-weight: 800;
    letter-spacing: 0.02em;
  }

  .tv-next {
    grid-column: 1;
    grid-row: 2;
    box-sizing: border-box;
    padding: calc(var(--u) * 12) calc(var(--u) * 18) calc(var(--u) * 14);
    background: var(--surface);
    border-radius: calc(var(--u) * 18);
    box-shadow: var(--shadow-card);
  }

  .tv-next h2,
  .tv-in h2 {
    margin: 0 0 calc(var(--u) * 6);
    color: var(--muted);
    font-size: calc(var(--u) * 20);
    font-weight: 800;
    letter-spacing: 0.09em;
    text-transform: uppercase;
  }

  .tv-next ul {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: calc(var(--u) * 6) calc(var(--u) * 18);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .tv-next li {
    display: grid;
    grid-template-columns: calc(var(--u) * 80) calc(var(--u) * 54) minmax(0, 1fr);
    align-items: center;
    gap: calc(var(--u) * 8);
    min-width: 0;
    font-size: calc(var(--u) * 28);
    line-height: 1.15;
  }

  .tag {
    display: inline-grid;
    place-items: center;
    height: calc(var(--u) * 30);
    border-radius: calc(var(--u) * 9);
    background: var(--success-soft);
    color: var(--success);
    font-size: calc(var(--u) * 18);
    font-weight: 800;
    letter-spacing: 0.04em;
  }

  .tv-next li.leaves .tag {
    background: var(--surface-2);
    color: var(--muted);
  }

  .who {
    min-width: 0;
    overflow: hidden;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tv-next .when {
    font-variant-numeric: tabular-nums;
    font-weight: 800;
    color: var(--accent);
  }

  .tv-next li.leaves .when {
    color: var(--muted);
  }

  .tv-next-empty {
    margin: 0;
    color: var(--muted);
    font-size: calc(var(--u) * 28);
  }

  .seat {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: calc(var(--u) * 46);
    height: calc(var(--u) * 34);
    box-sizing: border-box;
    padding: 0 calc(var(--u) * 6);
    background: var(--accent-soft);
    border-radius: calc(var(--u) * 10);
    color: var(--accent-soft-ink);
    font-size: calc(var(--u) * 22);
    font-weight: 800;
  }

  /* ---- side column --------------------------------------------------- */
  .tv-side {
    display: flex;
    flex-direction: column;
    grid-column: 2;
    grid-row: 1 / span 2;
    gap: calc(var(--u) * 12);
    min-height: 0;
  }

  .tv-clock {
    box-sizing: border-box;
    padding: calc(var(--u) * 14) calc(var(--u) * 18) calc(var(--u) * 16);
    background: var(--accent);
    border-radius: calc(var(--u) * 18);
    box-shadow: var(--shadow-card);
    color: var(--on-accent);
  }

  .tv-clock .time {
    margin: 0;
    font-size: calc(var(--u) * 108);
    font-variant-numeric: tabular-nums;
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 1;
  }

  .tv-clock .date {
    margin: calc(var(--u) * 8) 0 0;
    font-size: calc(var(--u) * 26);
    font-weight: 700;
    white-space: nowrap;
  }

  .tv-free {
    display: flex;
    align-items: center;
    gap: calc(var(--u) * 16);
    box-sizing: border-box;
    padding: calc(var(--u) * 8) calc(var(--u) * 18);
    background: var(--surface);
    border-radius: calc(var(--u) * 18);
    box-shadow: var(--shadow-card);
  }

  .tv-free .number {
    margin: 0;
    color: var(--success);
    font-size: calc(var(--u) * 78);
    font-weight: 800;
    line-height: 1;
  }

  .tv-free.none .number {
    color: var(--danger);
  }

  .tv-free .label {
    display: flex;
    flex-direction: column;
    margin: 0;
    font-size: calc(var(--u) * 30);
    font-weight: 700;
    line-height: 1.1;
  }

  .tv-free .label span {
    color: var(--muted);
    font-size: calc(var(--u) * 22);
    font-weight: 600;
  }

  .tv-in {
    flex: 1;
    box-sizing: border-box;
    min-height: 0;
    padding: calc(var(--u) * 12) calc(var(--u) * 18);
    overflow: hidden;
    background: var(--surface);
    border-radius: calc(var(--u) * 18);
    box-shadow: var(--shadow-card);
  }

  .tv-in ul {
    display: flex;
    flex-direction: column;
    gap: calc(var(--u) * 5);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .tv-in li {
    display: flex;
    align-items: center;
    gap: calc(var(--u) * 12);
    font-size: calc(var(--u) * 29);
    font-weight: 700;
    line-height: 1.1;
  }

  .tv-in .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tv-in.dense ul {
    gap: calc(var(--u) * 2);
  }

  .tv-in.dense li {
    font-size: calc(var(--u) * 26);
  }

  .tv-in.dense .seat {
    height: calc(var(--u) * 31);
  }

  .tv-in .empty {
    margin: 0;
    color: var(--muted);
    font-size: calc(var(--u) * 28);
  }

  .tv-offline {
    position: absolute;
    right: calc(var(--u) * 20);
    bottom: calc(var(--u) * 6);
    color: var(--muted);
    font-size: calc(var(--u) * 16);
  }
</style>
