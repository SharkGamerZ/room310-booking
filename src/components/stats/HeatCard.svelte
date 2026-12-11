<script lang="ts">
  /** Average people in the room by weekday and hour, with the day average at the end of each row. */
  import type { OfficeHistory } from '../../../worker/office-stats';
  import { WEEKDAY_SHORT, heatAria, heatHeadline, heatStep, hourTicks, isYoung } from '../../lib/office-stats';
  import HeatLegend from './HeatLegend.svelte';
  import StatCard from './StatCard.svelte';

  let { history }: { history: OfficeHistory } = $props();

  const ticks = $derived(hourTicks(history.hours));
  const fmt = (value: number): string => (Number.isInteger(value) ? String(value) : value.toFixed(1));
</script>

<StatCard title="Busy hours" note="People in the room" headline={heatHeadline(history)}>
  <div class="grid" role="img" aria-label={heatAria(history)}>
    <div class="row axis" aria-hidden="true">
      <span></span>
      <div class="strip">{#each ticks as tick}<em>{tick.label}</em>{/each}</div>
      <span class="avg">avg</span>
    </div>
    {#each WEEKDAY_SHORT as name, row}
      {@const sample = history.weekday.samples[row]}
      <div class="row" aria-hidden="true">
        <b>{name}</b>
        <div class="strip" class:empty={sample === 0}>
          {#each history.weekday.avg[row] as value, index (index)}
            {#if value === null}
              <i class="none"></i>
            {:else}
              {@const step = heatStep(value, history.seatCount)}
              <i style:background={`var(--h${step})`} style:color={`var(--hk${step})`}>{Math.round(value)}</i>
            {/if}
          {/each}
        </div>
        <span class="avg">{history.weekday.dayAvg[row] === null ? 'n/a' : fmt(history.weekday.dayAvg[row] ?? 0)}</span>
      </div>
    {/each}
  </div>
  <HeatLegend />
  {#if isYoung(history)}
    <p class="hint">Too early to compare weekdays.{#if history.weekday.samples.includes(0)} Hatched rows have no finished day yet.{/if}</p>
  {/if}
</StatCard>

<style>
  .grid {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .row {
    display: grid;
    grid-template-columns: 32px minmax(0, 1fr) 34px;
    gap: 6px;
    align-items: center;
  }
  .strip {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
    gap: 2px;
  }
  .axis em {
    font: 500 10.5px/12px var(--font-sans);
    font-style: normal;
    color: var(--muted);
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  b {
    font: 600 13px/18px var(--font-sans);
    color: var(--ink);
  }
  .avg {
    font: 600 12px/16px var(--font-sans);
    color: var(--muted);
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .strip i {
    display: grid;
    place-items: center;
    height: 28px;
    border-radius: 3px;
    font: 600 11px/1 var(--font-sans);
    font-style: normal;
    font-variant-numeric: tabular-nums;
    box-shadow: inset 0 0 0 1px var(--h0-line);
  }
  .strip i.none {
    background: repeating-linear-gradient(135deg, transparent 0 4px, var(--line) 4px 5px);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .hint {
    margin: 0;
    font: 500 12px/16px var(--font-sans);
    color: var(--muted);
  }
</style>
