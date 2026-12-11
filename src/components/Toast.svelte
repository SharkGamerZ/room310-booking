<script lang="ts">
  /**
   * A slim message: "Seat 3 booked …" with an optional Undo. It dismisses itself
   * after 4 s (the timer pauses while the pointer or the keyboard is on it),
   * and goes away on the × or a swipe sideways. Phone: at the top under the
   * header, so the hour dock stays free. Desktop: bottom left.
   */
  import { onMount, untrack } from 'svelte';

  let {
    text,
    undoable = false,
    phone,
    onUndo,
    onDismiss,
    duration = 4000
  }: {
    text: string;
    undoable?: boolean;
    phone: boolean;
    onUndo: () => void;
    onDismiss: () => void;
    duration?: number;
  } = $props();

  let el = $state<HTMLElement | null>(null);
  let dx = $state(0);
  let leaving = $state(false);
  let remaining = untrack(() => duration);
  let startedAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let paused = false;

  function arm(): void {
    clearTimeout(timer);
    startedAt = Date.now();
    timer = setTimeout(onDismiss, remaining);
  }
  function pause(): void {
    if (paused) return;
    paused = true;
    clearTimeout(timer);
    remaining = Math.max(1200, remaining - (Date.now() - startedAt));
  }
  function resume(): void {
    if (!paused) return;
    paused = false;
    arm();
  }

  onMount(() => {
    arm();
    return () => clearTimeout(timer);
  });

  let drag: { x: number; y: number; id: number } | null = null;
  function down(event: PointerEvent): void {
    if ((event.target as Element).closest('button')) return;
    drag = { x: event.clientX, y: event.clientY, id: event.pointerId };
    el?.setPointerCapture?.(event.pointerId);
    pause();
  }
  function move(event: PointerEvent): void {
    if (!drag) return;
    dx = event.clientX - drag.x;
  }
  function up(event: PointerEvent): void {
    if (!drag) return;
    const moved = event.clientX - drag.x;
    const up = phone ? drag.y - event.clientY : 0;
    drag = null;
    if (Math.abs(moved) > 60 || up > 30) {
      leaving = true;
      dx = moved === 0 ? 0 : moved > 0 ? 400 : -400;
      setTimeout(onDismiss, 140);
    } else {
      dx = 0;
      resume();
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="snack"
  class:phone
  class:leaving
  bind:this={el}
  role="status"
  aria-live="polite"
  style:transform={dx ? `translateX(${dx}px)` : undefined}
  onmouseenter={pause}
  onmouseleave={resume}
  onfocusin={pause}
  onfocusout={resume}
  onpointerdown={down}
  onpointermove={move}
  onpointerup={up}
  onpointercancel={() => {
    drag = null;
    dx = 0;
    resume();
  }}
>
  <span class="t">{text}</span>
  {#if undoable}<button type="button" class="undo" onclick={onUndo}>Undo</button>{/if}
  <button type="button" class="close" aria-label="Dismiss message" onclick={onDismiss}>
    <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M5 5l8 8M13 5l-8 8" /></svg>
  </button>
</div>

<style>
  .snack {
    position: fixed;
    z-index: 60;
    left: 24px;
    bottom: 24px;
    width: min(420px, calc(100vw - 32px));
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: 48px;
    padding: 2px 4px 2px 16px;
    border-radius: 14px;
    background: var(--toast-bg);
    color: var(--toast-text);
    box-shadow: var(--shadow-pop);
    font: 500 14px/19px var(--font-sans);
    touch-action: pan-y;
    animation: in var(--dur-toast) var(--ease-sheet-in);
    transition:
      transform 140ms var(--ease-standard),
      opacity 140ms var(--ease-standard);
  }
  .snack.phone {
    left: 10px;
    right: 10px;
    bottom: auto;
    top: calc(56px + env(safe-area-inset-top));
    width: auto;
    animation-name: in-top;
  }
  .snack.leaving {
    opacity: 0;
  }
  .t {
    flex: 1;
    min-width: 0;
    padding: 6px 0;
  }
  button {
    flex: none;
    min-width: 44px;
    height: 44px;
    border: 0;
    border-radius: 10px;
    background: none;
    color: inherit;
    cursor: pointer;
    display: grid;
    place-items: center;
    font: inherit;
    padding: 0;
  }
  .undo {
    padding: 0 12px;
    font-weight: 750;
    color: var(--toast-action);
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .close {
    opacity: 0.85;
  }
  button:hover {
    background: var(--toast-hover);
  }
  .close svg {
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
  }
  @keyframes in {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
  }
  @keyframes in-top {
    from {
      opacity: 0;
      transform: translateY(-8px);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .snack {
      animation: none;
      transition: none;
    }
  }
</style>
