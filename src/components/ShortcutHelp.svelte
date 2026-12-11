<script lang="ts">
  import { onMount } from 'svelte';
  import { SHORTCUT_HELP } from '../lib/shortcuts';

  let { onClose }: { onClose: () => void } = $props();
  let closeButton = $state<HTMLButtonElement | null>(null);
  let opener: Element | null = null;

  onMount(() => {
    opener = document.activeElement;
    closeButton?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  });

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' || event.key === '?') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === 'Tab') {
      // One button inside: keep focus on it.
      event.preventDefault();
      closeButton?.focus();
    }
  }
</script>

<svelte:window onkeydowncapture={onKeydown} />

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="back" onclick={(event) => event.target === event.currentTarget && onClose()}>
  <div class="dlg" role="dialog" aria-modal="true" aria-labelledby="kb-t" tabindex="-1">
    <div class="top">
      <h2 id="kb-t">Keyboard shortcuts</h2>
      <button bind:this={closeButton} type="button" class="x" aria-label="Close shortcuts" onclick={onClose}>
        <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M4 4l10 10M14 4L4 14" /></svg>
      </button>
    </div>
    <dl>
      {#each SHORTCUT_HELP as row}
        <div class="r">
          <dt>{#each row.keys as key}<kbd>{key}</kbd>{/each}</dt>
          <dd>{row.text}</dd>
        </div>
      {/each}
    </dl>
  </div>
</div>

<style>
  .back {
    position: fixed;
    inset: 0;
    z-index: 60;
    background: var(--scrim);
    display: grid;
    place-items: center;
    padding: 16px;
    animation: fade var(--dur-color) var(--ease-standard);
  }
  .dlg {
    width: min(460px, 100%);
    max-height: calc(100dvh - 32px);
    overflow: auto;
    background: var(--raised);
    color: var(--ink);
    border-radius: 18px;
    box-shadow: var(--shadow-pop), inset 0 0 0 1px var(--card-edge);
    padding: 12px 20px 18px;
    animation: rise var(--dur-sheet) var(--ease-sheet-in);
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  h2 {
    margin: 0;
    font: 700 20px/26px var(--font-serif);
    letter-spacing: 0;
  }
  .x {
    width: 44px;
    height: 44px;
    margin-right: -10px;
    border: 0;
    background: none;
    border-radius: 12px;
    display: grid;
    place-items: center;
    cursor: pointer;
    color: var(--muted);
  }
  .x:hover {
    background: var(--surface-2);
  }
  .x:focus-visible {
    outline: 3px solid var(--focus);
    outline-offset: 2px;
  }
  .x svg {
    width: 18px;
    height: 18px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
  }
  dl {
    margin: 4px 0 0;
  }
  .r {
    display: grid;
    grid-template-columns: 112px minmax(0, 1fr);
    gap: 12px;
    align-items: center;
    min-height: 38px;
    border-top: 1px solid var(--line);
  }
  .r:first-child {
    border-top: 0;
  }
  dt {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
  }
  dd {
    margin: 0;
    font-size: 14px;
    line-height: 19px;
  }
  kbd {
    min-width: 26px;
    height: 26px;
    padding: 0 7px;
    display: inline-grid;
    place-items: center;
    border-radius: 7px;
    border: 1px solid var(--line-strong);
    border-bottom-width: 2px;
    background: var(--surface-2);
    font: 650 13px/1 var(--font-sans);
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(10px);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .back,
    .dlg {
      animation: none;
    }
  }
</style>
