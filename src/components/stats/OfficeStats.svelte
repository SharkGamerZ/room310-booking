<script lang="ts" module>
  import { api } from '../../lib/api';
  import type { OfficeStats } from '../../../worker/office-stats';
  import type { PersonStats } from '../../../worker/stats';

  /** Last answers, so closing and reopening the tab does not ask the server again within a minute. */
  let memo: { day: string; at: number; office: OfficeStats; mine: PersonStats | null } | null = null;
  const FRESH_MS = 60_000;

  export function forgetOfficeStats(): void {
    memo = null;
  }

  async function loadAll(today: string, force: boolean): Promise<{ office: OfficeStats; mine: PersonStats | null }> {
    if (!force && memo && memo.day === today && Date.now() - memo.at < FRESH_MS) return memo;
    // The personal card is a nicety: the room's numbers must not fail because of it.
    const [office, mine] = await Promise.all([api.officeStats(), api.stats().then((data) => data.stats).catch(() => null)]);
    memo = { day: today, at: Date.now(), office, mine };
    return memo;
  }
</script>

<script lang="ts">
  /**
   * "Stats": how full the room is. Free seats ahead, busy hours, busiest days,
   * seats, weeks, away/guest/closed totals, and your own days. All numbers are
   * about the room (no names); the last card is only yours. Loaded the first
   * time the tab opens.
   */
  import { onMount } from 'svelte';
  import { basisText, isYoung } from '../../lib/office-stats';
  import BusiestCard from './BusiestCard.svelte';
  import FactsCard from './FactsCard.svelte';
  import ForecastCard from './ForecastCard.svelte';
  import HeatCard from './HeatCard.svelte';
  import MineCard from './MineCard.svelte';
  import SeatsCard from './SeatsCard.svelte';
  import StatCard from './StatCard.svelte';
  import TrendCard from './TrendCard.svelte';

  let { today, onOpenYou }: { today: string; onOpenYou?: () => void } = $props();

  let office = $state<OfficeStats | null>(null);
  let mine = $state<PersonStats | null>(null);
  let failed = $state(false);
  let alive = true;

  async function load(force = false): Promise<void> {
    failed = false;
    try {
      const result = await loadAll(today, force);
      if (!alive) return;
      office = result.office;
      mine = result.mine;
    } catch {
      if (alive) failed = true;
    }
  }

  onMount(() => {
    void load();
    return () => {
      alive = false;
    };
  });

  let history = $derived(office?.history ?? null);
</script>

<div class="stats">
  {#if failed}
    <StatCard title="Stats">
      <p class="msg">The stats did not load. Check the connection and try again.</p>
      <button type="button" class="ui-btn" onclick={() => load(true)}>Try again</button>
    </StatCard>
  {:else if !office || !history}
    <div class="skeleton" aria-busy="true" aria-label="Loading stats">
      <i></i><i></i><i></i>
    </div>
  {:else}
    <ForecastCard forecast={office.forecast} {today} />
    <p class="basis" class:young={isYoung(history)}>{basisText(history)}</p>
    {#if history.days === 0}
      <StatCard title="History" headline="Nothing to show yet.">
        <p class="msg">Busy hours, busiest days and seat use fill in after the first finished office day.</p>
      </StatCard>
    {:else}
      <HeatCard {history} />
      <BusiestCard {history} />
      <SeatsCard {history} />
      <TrendCard {history} />
      <FactsCard {history} />
    {/if}
    {#if mine}<MineCard stats={mine} {onOpenYou} />{/if}
  {/if}
</div>

<style>
  .stats {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding-bottom: 4px;
  }
  .basis {
    margin: 2px 2px -2px;
    font: 500 12px/16px var(--font-sans);
    color: var(--muted);
  }
  .msg {
    margin: 0;
    font: 500 13px/18px var(--font-sans);
    color: var(--muted);
  }
  .skeleton {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .skeleton i {
    height: 140px;
    border-radius: 14px;
    background: var(--surface-2);
  }
  button {
    align-self: flex-start;
  }
</style>
