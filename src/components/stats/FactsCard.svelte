<script lang="ts">
  /** Three plain numbers: hours fixed-seat owners were away, guest bookings, closed weekdays. No names. */
  import type { OfficeHistory } from '../../../worker/office-stats';
  import { awayText, closedText, guestText } from '../../lib/office-stats';
  import StatCard from './StatCard.svelte';

  let { history }: { history: OfficeHistory } = $props();

  const items = $derived([
    { label: 'Away hours', ...awayText(history.away) },
    { label: 'Guests', ...guestText(history.guests) },
    { label: 'Closed days', ...closedText(history.closedDays) }
  ]);
</script>

<StatCard title="Away, guests, closed">
  <dl>
    {#each items as item (item.label)}
      <div>
        <dt>{item.label}</dt>
        <dd><b>{item.big}</b><span>{item.line}</span></dd>
      </div>
    {/each}
  </dl>
</StatCard>

<style>
  dl {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  div {
    display: grid;
    grid-template-columns: 84px minmax(0, 1fr);
    gap: 10px;
    align-items: start;
  }
  dt {
    font: 600 12px/16px var(--font-sans);
    color: var(--muted);
    padding-top: 7px;
  }
  dd {
    margin: 0;
    display: grid;
    grid-template-columns: 76px minmax(0, 1fr);
    gap: 4px 10px;
    align-items: baseline;
  }
  b {
    font: 700 24px/28px var(--font-serif);
    color: var(--ink);
    font-variant-numeric: tabular-nums;
  }
  span {
    font: 500 12.5px/17px var(--font-sans);
    color: var(--muted);
  }
</style>
