<script lang="ts">
  /** Average use per week, oldest on the left. Needs two weeks of data to say anything. */
  import type { OfficeHistory } from '../../../worker/office-stats';
  import { FULL_WEEK_DAYS, dateLabel, percent, shareBars, trendAria, trendHeadline } from '../../lib/office-stats';
  import StatCard from './StatCard.svelte';

  let { history }: { history: OfficeHistory } = $props();

  const W = 300;
  const H = 70;
  const bars = $derived(shareBars(history.weeks.map((week) => week.use), W, H, 8));
</script>

<StatCard title="Week by week" note="Average use" headline={trendHeadline(history.weeks)}>
  {#if history.weeks.length < 2}
    <p class="none">The trend appears once two calendar weeks have a finished office day.</p>
  {:else}
    <svg viewBox="0 0 {W} {H + 30}" role="img" aria-label={trendAria(history.weeks)}>
      <line x1="0" y1={H + 12.5} x2={W} y2={H + 12.5} class="base" />
      {#each bars as bar, index}
        {@const week = history.weeks[index]}
        <rect x={bar.x} y={bar.y + 12} width={bar.width} height={bar.height} rx="3" class="b" class:now={bar.last} class:part={week.days < FULL_WEEK_DAYS} />
        <text x={bar.x + bar.width / 2} y={bar.y + 9} text-anchor="middle" class="v">{percent(week.use)}</text>
        <text x={bar.x + bar.width / 2} y={H + 26} text-anchor="middle" class="l">{dateLabel(week.start).replace(' ', ' ')}</text>
      {/each}
    </svg>
    <p class="note">{history.weeks.some((week) => week.days < FULL_WEEK_DAYS) ? 'Weeks start on the date shown. Paler bars have fewer than three finished office days.' : 'Weeks start on the date shown.'}</p>
  {/if}
</StatCard>

<style>
  .none,
  .note {
    margin: 0;
    font: 500 12px/16px var(--font-sans);
    color: var(--muted);
  }
  .none {
    font-size: 13px;
    line-height: 18px;
  }
  svg {
    display: block;
    width: 100%;
    height: auto;
    overflow: visible;
  }
  .base {
    stroke: var(--line);
    stroke-width: 1;
  }
  .b {
    fill: var(--line-strong);
  }
  .b.now {
    fill: var(--accent);
  }
  .b.part {
    opacity: 0.55;
  }
  .v {
    font: 700 10.5px var(--font-sans);
    fill: var(--ink);
    font-variant-numeric: tabular-nums;
  }
  .l {
    font: 500 9.5px var(--font-sans);
    fill: var(--muted);
  }
</style>
