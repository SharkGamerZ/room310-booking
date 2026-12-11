<script lang="ts">
  /** Your own days per weekday over the same weeks, from the existing personal stats. Only you ever see this. */
  import type { PersonStats } from '../../../worker/stats';
  import { WEEKDAY_LONG, WEEKDAY_SHORT, ownWeekdayAria, plural, shareBars } from '../../lib/office-stats';
  import StatCard from './StatCard.svelte';

  let { stats, onOpenYou }: { stats: PersonStats; onOpenYou?: () => void } = $props();

  const days = $derived(stats.patterns.weekdayDays);
  const top = $derived(Math.max(1, ...days));
  const bars = $derived(shareBars(days.map((count) => count / top), 220, 46, 10));
  const favourite = $derived(stats.patterns.favouriteWeekday);
</script>

<StatCard
  title="You"
  note={`Last ${stats.weeks.length} weeks`}
  headline={stats.patterns.days === 0
    ? 'You have not been in the room yet.'
    : `${plural(stats.patterns.days, 'day')} in the room${favourite !== null ? `, most on ${WEEKDAY_LONG[favourite]}` : ''}.`}
>
  {#if stats.patterns.days > 0}
    <svg viewBox="0 0 220 72" role="img" aria-label={ownWeekdayAria(days)}>
      {#each bars as bar, index}
        <rect x={bar.x} y={bar.y + 10} width={bar.width} height={bar.height} rx="3" class="b" class:fav={index === favourite} />
        <text x={bar.x + bar.width / 2} y={bar.y + 7} text-anchor="middle" class="v">{days[index]}</text>
        <text x={bar.x + bar.width / 2} y="70" text-anchor="middle" class="l">{WEEKDAY_SHORT[index]}</text>
      {/each}
    </svg>
  {/if}
  {#if onOpenYou}<button type="button" class="ui-link" onclick={onOpenYou}>Levels, badges and your pattern are in the You tab</button>{/if}
</StatCard>

<style>
  svg {
    display: block;
    width: 100%;
    max-width: 260px;
    height: auto;
    overflow: visible;
  }
  .b {
    fill: var(--line-strong);
  }
  .b.fav {
    fill: var(--accent);
  }
  .v {
    font: 700 10.5px var(--font-sans);
    fill: var(--ink);
  }
  .l {
    font: 500 10px var(--font-sans);
    fill: var(--muted);
  }
  button {
    align-self: flex-start;
    text-align: left;
    font-size: 12.5px;
  }
</style>
