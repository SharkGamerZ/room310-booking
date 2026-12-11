<script lang="ts">
  /** The room's ten seats, laid out as in the room (1-5 under the window, 6-10 by the door), shaded by use. */
  import type { OfficeHistory } from '../../../worker/office-stats';
  import { YOUNG_DAYS, percent, seatRows, seatStep, seatsAria, sharedSeatSpread } from '../../lib/office-stats';
  import HeatLegend from './HeatLegend.svelte';
  import StatCard from './StatCard.svelte';

  let { history }: { history: OfficeHistory } = $props();

  const rows = $derived(seatRows(history.seats));
  const spread = $derived(sharedSeatSpread(history.seats));
</script>

<StatCard
  title="Seats"
  note="Share of office hours taken"
  headline={spread && history.days >= YOUNG_DAYS ? `Shared seat ${spread.most} is taken most, seat ${spread.least} least.` : ''}
>
  <div class="room" role="img" aria-label={seatsAria(history.seats)}>
    <span class="edge" aria-hidden="true">Window</span>
    {#each rows as row, index}
      <div class="row" aria-hidden="true">
        {#each row as seat (seat.seat)}
          {@const step = seatStep(seat.use)}
          <div class="tile" style:background={`var(--h${step})`} style:color={`var(--hk${step})`}>
            <b>{seat.seat}</b>
            <span>{percent(seat.use)}</span>
            {#if seat.fixed}<u title="Fixed seat"></u>{/if}
          </div>
        {/each}
      </div>
      {#if index === 0}<div class="desks" aria-hidden="true"></div>{/if}
    {/each}
    <span class="edge" aria-hidden="true">Door</span>
  </div>
  <div class="keys">
    <HeatLegend low="Never" high="Always" />
    <span class="fixed"><u></u> Fixed seat</span>
  </div>
</StatCard>

<style>
  .room {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .edge {
    font: 600 10.5px/12px var(--font-sans);
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--muted);
    text-align: center;
  }
  .row {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 6px;
  }
  .desks {
    height: 4px;
    border-radius: 2px;
    background: var(--line);
    margin: 0 4px;
  }
  .tile {
    position: relative;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    min-height: 54px;
    border-radius: 8px;
    box-shadow: inset 0 0 0 1px var(--h0-line);
  }
  .tile b {
    font: 700 17px/20px var(--font-serif);
  }
  .tile span {
    font: 600 11.5px/14px var(--font-sans);
    font-variant-numeric: tabular-nums;
  }
  u {
    position: absolute;
    top: 5px;
    right: 5px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
    text-decoration: none;
  }
  .keys {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .fixed {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font: 500 11.5px/14px var(--font-sans);
    color: var(--muted);
  }
  .fixed u {
    position: static;
    background: var(--ink);
  }
</style>
