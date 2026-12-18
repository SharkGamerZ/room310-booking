<script lang="ts">
  /**
   * Light / auto / dark in one tap, always visible (header on desktop, corner of the room on phones).
   * Auto follows the device. Each segment is a 44 px target; the glyph stays small and quiet.
   */
  import { theme, type Mode } from '../lib/theme.svelte';

  const MODES: Array<[Mode, string]> = [
    ['light', 'Light'],
    ['auto', 'Auto'],
    ['dark', 'Dark']
  ];
</script>

<div class="ts" role="group" aria-label="Colour theme">
  {#each MODES as [mode, label]}
    <button
      type="button"
      aria-pressed={theme.mode === mode}
      aria-label={mode === 'auto' ? 'Theme: follow this device' : `Theme: ${label.toLowerCase()}`}
      title={label}
      onclick={() => theme.set(mode)}
    >
      <svg viewBox="0 0 18 18" aria-hidden="true">
        {#if mode === 'light'}
          <circle cx="9" cy="9" r="3.2" /><path d="M9 1.8v1.9M9 14.3v1.9M1.8 9h1.9M14.3 9h1.9M3.9 3.9l1.3 1.3M12.8 12.8l1.3 1.3M3.9 14.1l1.3-1.3M12.8 5.2l1.3-1.3" />
        {:else if mode === 'dark'}
          <path d="M14.6 10.8A6 6 0 0 1 7.2 3.4a6 6 0 1 0 7.4 7.4Z" />
        {:else}
          <circle cx="9" cy="9" r="6" /><path d="M9 3v12" /><path class="half" d="M9 3a6 6 0 0 0 0 12Z" />
        {/if}
      </svg>
    </button>
  {/each}
</div>

<style>
  .ts {
    display: inline-flex;
    flex: none;
    border-radius: 999px;
    background: var(--surface-2);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  button {
    width: 44px;
    height: 44px;
    padding: 0;
    border: 0;
    background: none;
    display: grid;
    place-items: center;
    cursor: pointer;
    color: var(--muted);
  }
  /* the pill is 32 px tall; the buttons keep their 44 px hit area through the margin */
  .ts {
    height: 32px;
    margin: 6px 0;
  }
  button {
    position: relative;
    z-index: 0;
    margin: -6px 0;
    border-radius: 999px;
  }
  button svg {
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .half {
    fill: currentColor;
    stroke: none;
  }
  button[aria-pressed='true'] {
    color: var(--on-accent);
  }
  button[aria-pressed='true']::before {
    content: '';
    position: absolute;
    width: 36px;
    height: 28px;
    border-radius: 999px;
    background: var(--accent);
    z-index: -1;
  }
  button:hover:not([aria-pressed='true']) {
    color: var(--ink);
  }
  button:focus-visible {
    outline: 3px solid var(--focus);
    outline-offset: -3px;
  }
</style>
