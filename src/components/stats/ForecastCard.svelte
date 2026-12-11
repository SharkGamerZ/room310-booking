<script lang="ts">
  /** Free seats over the next office days, one row per day, one cell per office hour. */
  import type { Forecast } from '../../../worker/office-stats';
  import { dayAria, dayLabel, dayLine, forecastHeadline, hourTicks, heatStep, weekWord } from '../../lib/office-stats';
  import StatCard from './StatCard.svelte';

  let { forecast, today }: { forecast: Forecast; today: string } = $props();

  const ticks = $derived(hourTicks(forecast.hours));
  const groups = $derived.by(() => {
    const out: Array<{ word: string; days: Forecast['days'] }> = [];
    for (const day of forecast.days) {
      const word = weekWord(day.date, today);
      const last = out[out.length - 1];
      if (last && last.word === word) last.days.push(day);
      else out.push({ word, days: [day] });
    }
    return out;
  });
</script>

<StatCard title="Free seats ahead" note="Number = free seats" headline={forecastHeadline(forecast)}>
  {#if forecast.days.length === 0}
    <p class="none">No office days ahead.</p>
  {:else}
    <div class="grid" role="group" aria-label="Free seats by day and hour">
      <div class="axis" aria-hidden="true">
        <span></span>
        <div class="strip">{#each ticks as tick}<em>{tick.label}</em>{/each}</div>
      </div>
      {#each groups as group (group.word)}
        <h4>{group.word}</h4>
        {#each group.days as day (day.date)}
          <div class="row" role="img" aria-label={dayAria(day, forecast.hours)}>
            <b>{dayLabel(day.date)}</b>
            <div class="body">
              {#if day.closed !== null}
                <div class="strip shut"></div>
              {:else}
                <div class="strip">
                  {#each day.free as free, index (index)}
                    {@const step = heatStep(forecast.seatCount - free, forecast.seatCount)}
                    <i style:background={`var(--h${step})`} style:color={`var(--hk${step})`}>{free}</i>
                  {/each}
                </div>
              {/if}
              <span class="line">{dayLine(day, forecast.hours)}</span>
            </div>
          </div>
        {/each}
      {/each}
    </div>
  {/if}
</StatCard>

<style>
  .none {
    margin: 0;
    font: 500 13px/18px var(--font-sans);
    color: var(--muted);
  }
  .grid {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .axis,
  .row {
    display: grid;
    grid-template-columns: 46px minmax(0, 1fr);
    gap: 6px;
    align-items: start;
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
  h4 {
    margin: 4px 0 -2px;
    font: 600 12px/16px var(--font-sans);
    color: var(--muted);
  }
  .row b {
    font: 600 13px/22px var(--font-sans);
    color: var(--ink);
    white-space: nowrap;
  }
  .body {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .strip i {
    display: grid;
    place-items: center;
    height: 22px;
    border-radius: 3px;
    font: 600 11px/1 var(--font-sans);
    font-style: normal;
    font-variant-numeric: tabular-nums;
    box-shadow: inset 0 0 0 1px var(--h0-line);
  }
  .strip.shut {
    height: 22px;
    border-radius: 3px;
    background: repeating-linear-gradient(135deg, transparent 0 4px, var(--line) 4px 5px);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .line {
    font: 500 12px/16px var(--font-sans);
    color: var(--muted);
  }
</style>
