<script lang="ts">
  /** The fullest dates of the period as bars: average people over the office hours, the peak in words. */
  import type { OfficeHistory } from '../../../worker/office-stats';
  import { dayLabel, dateLabel } from '../../lib/office-stats';
  import StatCard from './StatCard.svelte';

  let { history }: { history: OfficeHistory } = $props();

  const fmt = (value: number): string => (Number.isInteger(value) ? String(value) : value.toFixed(1));
</script>

<StatCard title="Busiest days" note="Average people, peak">
  {#if history.busiest.length === 0}
    <p class="none">No finished day yet.</p>
  {:else}
    <ol>
      {#each history.busiest as day (day.date)}
        <li>
          <span class="when"><b>{dayLabel(day.date)}</b> <small>{dateLabel(day.date).split(' ')[1]}</small></span>
          <span class="bar" aria-hidden="true"><i style:width={`${Math.max(3, (day.avg / history.seatCount) * 100)}%`}></i></span>
          <span class="val">{fmt(day.avg)} <small>peak {day.peak}</small></span>
        </li>
      {/each}
    </ol>
  {/if}
</StatCard>

<style>
  .none {
    margin: 0;
    font: 500 13px/18px var(--font-sans);
    color: var(--muted);
  }
  ol {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  li {
    display: grid;
    grid-template-columns: 92px minmax(0, 1fr) 76px;
    gap: 8px;
    align-items: center;
  }
  .when {
    white-space: nowrap;
  }
  .when b {
    font: 600 13px/18px var(--font-sans);
    color: var(--ink);
  }
  small {
    font: 500 11.5px/14px var(--font-sans);
    color: var(--muted);
  }
  .bar {
    height: 10px;
    border-radius: 999px;
    background: var(--surface-2);
    box-shadow: inset 0 0 0 1px var(--line);
    overflow: hidden;
  }
  .bar i {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: var(--accent);
  }
  .val {
    font: 700 13px/18px var(--font-sans);
    color: var(--ink);
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
</style>
