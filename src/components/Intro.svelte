<script lang="ts">
  /**
   * First-run intro: four short cards, skippable, shown once per device. One dimmed layer, one ring placed
   * from an element that already exists, one card. If the element is missing the card is centred. It moves nothing.
   * A lazy chunk: returning users never download it.
   */
  import { onMount } from 'svelte';
  import { introSeen } from '../lib/intro';
  import { introSteps } from '../lib/intro-steps';

  let { phone, seat, onClose }: { phone: boolean; seat: number | null; onClose: () => void } = $props();

  const steps = introSteps(phone, seat);
  let at = $state(0);
  let rect = $state<{ x: number; y: number; w: number; h: number } | null>(null);
  let next = $state<HTMLButtonElement | null>(null);
  let step = $derived(steps[at]);
  let last = $derived(at === steps.length - 1);
  /** The card sits on the other half of the screen from what it points at. */
  let top = $derived(rect !== null && rect.y + rect.h / 2 > innerHeight / 2);

  function place(): void {
    const element = step.target?.map((selector) => document.querySelector(selector)).find(Boolean);
    const box = element?.getBoundingClientRect();
    rect = box && box.width > 0 && box.height > 0 ? { x: box.left - 6, y: box.top - 6, w: box.width + 12, h: box.height + 12 } : null;
  }

  function close(): void {
    introSeen();
    if (new URLSearchParams(location.search).has('intro')) history.replaceState(null, '', location.pathname);
    onClose();
  }

  $effect(() => {
    void at;
    place();
  });

  onMount(() => next?.focus());
</script>

<svelte:window onresize={place} onkeydown={(event) => event.key === 'Escape' && close()} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="ov" class:plain={rect === null} role="dialog" aria-modal="true" aria-label="Quick tour" onclick={(event) => event.target === event.currentTarget && close()}>
  {#if rect}<i class="ring" style:left={`${rect.x}px`} style:top={`${rect.y}px`} style:width={`${rect.w}px`} style:height={`${rect.h}px`}></i>{/if}
  <div class="card" class:top class:mid={rect === null}>
    <p class="n">{at + 1} of {steps.length}</p>
    <p class="t">{step.text}</p>
    <div class="row">
      <button class="skip" type="button" onclick={close}>Skip</button>
      {#if last}<a class="help" href="/help.html">Help</a>{/if}
      <button class="go" type="button" bind:this={next} onclick={() => (last ? close() : (at += 1))}>{last ? 'Done' : 'Next'}</button>
    </div>
  </div>
</div>

<style>
  .ov {
    position: fixed;
    inset: 0;
    z-index: 200;
  }
  .ov.plain {
    background: rgba(20, 14, 16, 0.55);
  }
  .ring {
    position: fixed;
    border-radius: 14px;
    box-shadow: 0 0 0 100vmax rgba(20, 14, 16, 0.55);
    outline: 3px solid #fff;
    pointer-events: none;
  }
  .card {
    position: fixed;
    left: 50%;
    bottom: 20px;
    translate: -50% 0;
    width: min(340px, calc(100vw - 32px));
    padding: 14px 16px;
    border-radius: 16px;
    background: var(--surface);
    color: var(--ink);
    box-shadow: var(--shadow-pop);
  }
  .card.top {
    top: 20px;
    bottom: auto;
  }
  .card.mid {
    top: 50%;
    bottom: auto;
    translate: -50% -50%;
  }
  .n {
    margin: 0 0 4px;
    color: var(--muted);
    font: 700 12px/16px var(--font-sans);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .t {
    margin: 0 0 12px;
    font: 500 16px/22px var(--font-sans);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .skip {
    margin-right: auto;
    min-height: 44px;
    padding: 0 4px;
    border: 0;
    background: none;
    color: var(--muted);
    font: 600 15px/1 var(--font-sans);
    cursor: pointer;
  }
  .help {
    color: var(--accent);
    font: 600 15px/1 var(--font-sans);
  }
  .go {
    min-width: 96px;
    min-height: 44px;
    padding: 0 18px;
    border: 0;
    border-radius: 999px;
    background: var(--accent);
    color: var(--on-accent);
    font: 700 15px/1 var(--font-sans);
    cursor: pointer;
  }
  .skip:focus-visible,
  .go:focus-visible,
  .help:focus-visible {
    outline: 3px solid var(--focus);
    outline-offset: 2px;
  }
</style>
