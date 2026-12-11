<script lang="ts">
  /**
   * Your own colour: the outline of your seat on the plan and your avatar in People. Eleven
   * hues (src/lib/people-colors.ts, no reds: red is "yours" on the plan) and "Automatic",
   * which keeps the colour the app picked from your name. Two people may share a colour.
   * Every swatch has a name; the chosen one also gets a tick, so colour is never the only sign.
   */
  import { initials, PERSON_COLOR_COUNT, PERSON_COLOR_NAMES } from '../../lib/people-colors';

  let {
    name,
    own,
    auto,
    busy = false,
    onPick
  }: {
    name: string;
    /** The slot the person chose, or null while the colour is automatic. */
    own: number | null;
    /** The automatic slot: shown on the "Automatic" button and as the preview before a pick. */
    auto: number;
    busy?: boolean;
    onPick: (slot: number | null) => void;
  } = $props();

  let shown = $derived(own ?? auto);
  const slots = Array.from({ length: PERSON_COLOR_COUNT }, (_, index) => index);
</script>

<section class="cp" aria-label="Your colour">
  <div class="top">
    <span class="prev" aria-hidden="true">
      <i class="tile" style:--pcol={`var(--pc${shown})`}></i>
      <i class="av" style:background={`var(--pc${shown})`}>{initials(name)}</i>
    </span>
    <div class="copy">
      <h3>Your colour</h3>
      <p>{own === null ? `Automatic: ${PERSON_COLOR_NAMES[auto]}` : PERSON_COLOR_NAMES[own]}. It outlines your seat on the plan and tints you in People.</p>
    </div>
  </div>
  <div class="row" role="radiogroup" aria-label="Pick a colour">
    {#each slots as slot (slot)}
      <button
        type="button"
        class="sw"
        role="radio"
        aria-checked={own === slot}
        aria-label={PERSON_COLOR_NAMES[slot]}
        title={PERSON_COLOR_NAMES[slot]}
        disabled={busy}
        onclick={() => onPick(slot)}
      >
        <i style:background={`var(--pc${slot})`}>
          {#if own === slot}
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.4 3 3 6-6.6" /></svg>
          {/if}
        </i>
      </button>
    {/each}
    <button type="button" class="auto" role="radio" aria-checked={own === null} disabled={busy} onclick={() => onPick(null)}>Automatic</button>
  </div>
</section>

<style>
  .cp {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px;
    border-radius: 16px;
    background: var(--surface-2);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .top {
    display: flex;
    gap: 12px;
    align-items: center;
  }
  .prev {
    flex: none;
    position: relative;
    width: 64px;
    height: 48px;
  }
  .tile {
    position: absolute;
    inset: 0;
    border-radius: 10px;
    background: var(--s-taken);
    box-shadow: inset 0 0 0 3px var(--pcol);
  }
  .av {
    position: absolute;
    right: -6px;
    bottom: -6px;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    color: var(--pc-ink);
    font: 700 11px/1 var(--font-sans);
    font-style: normal;
    box-shadow: 0 0 0 2px var(--surface-2);
  }
  .copy h3 {
    margin: 0;
    font: 700 11px/14px var(--font-sans);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .copy p {
    margin: 2px 0 0;
    font-size: 13px;
    line-height: 18px;
    color: var(--ink);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0;
    align-items: center;
  }
  .sw {
    width: 44px;
    height: 44px;
    padding: 0;
    border: 0;
    background: none;
    display: grid;
    place-items: center;
    cursor: pointer;
  }
  .sw i {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    transition: transform var(--dur-press) var(--ease-standard);
  }
  .sw:hover:not(:disabled) i {
    transform: scale(1.08);
  }
  .sw[aria-checked='true'] i {
    box-shadow: 0 0 0 2px var(--surface-2), 0 0 0 4px var(--ink);
  }
  .sw svg {
    width: 16px;
    height: 16px;
    fill: none;
    stroke: var(--pc-ink);
    stroke-width: 2.4;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .sw:focus-visible,
  .auto:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: -2px;
    border-radius: 12px;
  }
  .auto {
    min-height: 44px;
    margin-left: 4px;
    padding: 0 14px;
    border: 1px solid var(--line-strong);
    border-radius: 999px;
    background: none;
    color: var(--ink);
    font: 600 13px/18px var(--font-sans);
    cursor: pointer;
  }
  .auto[aria-checked='true'] {
    background: var(--ink);
    color: var(--surface);
    border-color: var(--ink);
  }
  button:disabled {
    cursor: default;
    opacity: 0.6;
  }
  @media (prefers-reduced-motion: reduce) {
    .sw i {
      transition: none;
    }
  }
</style>
