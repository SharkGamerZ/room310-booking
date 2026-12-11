<script lang="ts">
  /** One small line icon per badge, drawn on a 24 x 24 grid in the current colour. */
  import type { BadgeKey } from '../../../worker/stats';

  let { name, size = 24 }: { name: BadgeKey; size?: number } = $props();

  const PATHS: Record<Exclude<BadgeKey, 'century'>, string> = {
    first_booking: 'M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z',
    early_bird: 'M3 18h18M6.5 18a5.5 5.5 0 0 1 11 0M12 6V3M4.9 9.9 3.5 8.5M19.1 9.9l1.4-1.4',
    night_owl: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z',
    full_week: 'M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM4 10h16M8 3v4M16 3v4M9 15l2.2 2.2L15.5 13',
    regular: 'M4 20v-5M9 20v-8M14 20v-11M19 20V5',
    seat_explorer: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5z',
    planner: 'M8 4h8v3H8zM6 5.5H5a1 1 0 0 0-1 1V20a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V6.5a1 1 0 0 0-1-1h-1M8 12h8M8 16h5',
    team_player: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3.5 19a5.5 5.5 0 0 1 11 0M16 5.2a3 3 0 0 1 0 5.6M17.5 14a5.5 5.5 0 0 1 3 5'
  };
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="1.8"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {#if name === 'century'}
    <circle cx="12" cy="12" r="9" />
    <text x="12" y="15" text-anchor="middle" font-size="8" font-weight="700" fill="currentColor" stroke="none" font-family="var(--font-sans)">100</text>
  {:else}
    <path d={PATHS[name]} />
  {/if}
</svg>
