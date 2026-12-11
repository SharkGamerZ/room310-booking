<script lang="ts">
  import { PLAN_FIRST_HOUR, PLAN_HOURS, PLAN_LAST_HOUR, hourLabel, pad2 } from '../lib/plan';

  let {
    counts,
    hour,
    nowHour,
    dayLabel,
    closed = null,
    past = false,
    onHour
  }: {
    /** Head count per hour (07 to 18) for the selected day. */
    counts: number[];
    hour: number;
    /** Current hour on this day, else null. */
    nowHour: number | null;
    dayLabel: string;
    /** Label of the closure when the day is closed, else null. */
    closed?: string | null;
    /** A day that has gone by. */
    past?: boolean;
    onHour: (hour: number) => void;
  } = $props();

  let strip = $state<HTMLDivElement | null>(null);
  let dragging = false;

  /** Text colour for a step of the ramp (AA on every step, light and dark). */
  const ink = (count: number): string => `var(--hk${Math.min(10, Math.max(0, count))})`;

  function hourAt(clientX: number): number {
    if (!strip) return hour;
    const cells = strip.children;
    const first = cells[0]?.getBoundingClientRect();
    const last = cells[cells.length - 1]?.getBoundingClientRect();
    if (!first || !last) return hour;
    const ratio = (clientX - first.left) / (last.right - first.left);
    const index = Math.max(0, Math.min(PLAN_HOURS.length - 1, Math.floor(ratio * PLAN_HOURS.length)));
    return PLAN_FIRST_HOUR + index;
  }

  function pick(clientX: number): void {
    const next = hourAt(clientX);
    if (next !== hour) onHour(next);
  }

  function onKey(event: KeyboardEvent): void {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 };
    if (event.key in step) {
      event.preventDefault();
      onHour(Math.max(PLAN_FIRST_HOUR, Math.min(PLAN_LAST_HOUR, hour + step[event.key])));
    } else if (event.key === 'Home') {
      event.preventDefault();
      onHour(PLAN_FIRST_HOUR);
    } else if (event.key === 'End') {
      event.preventDefault();
      onHour(PLAN_LAST_HOUR);
    }
  }

  let current = $derived(counts[hour - PLAN_FIRST_HOUR] ?? 0);
</script>

<div
  class="hs"
  class:is-closed={closed !== null}
  class:is-past={past}
  bind:this={strip}
  role="slider"
  tabindex="0"
  aria-label={`Hour on ${dayLabel}`}
  aria-valuemin={PLAN_FIRST_HOUR}
  aria-valuemax={PLAN_LAST_HOUR}
  aria-valuenow={hour}
  aria-valuetext={closed ? `${hourLabel(hour)}, closed: ${closed}` : `${hourLabel(hour)}, ${current} ${current === 1 ? 'person' : 'people'} in`}
  onkeydown={onKey}
  onpointerdown={(event) => {
    dragging = true;
    strip?.setPointerCapture?.(event.pointerId);
    pick(event.clientX);
  }}
  onpointermove={(event) => {
    if (dragging) pick(event.clientX);
  }}
  onpointerup={() => (dragging = false)}
  onpointercancel={() => (dragging = false)}
>
  {#each PLAN_HOURS as h, index}
    {@const known = counts[index] !== undefined}
    {@const count = counts[index] ?? 0}
    <i
      class:wait={!known}
      class:c0={count === 0}
      class:on={h === hour}
      class:is-now={h === nowHour}
      style:background={closed !== null ? undefined : `var(--h${Math.min(10, count)})`}
      style:color={closed !== null ? undefined : ink(count)}>{closed !== null ? '' : known ? count : ''}</i
    >
  {/each}
</div>
<div class="ax" aria-hidden="true">
  {#each PLAN_HOURS as h}
    <span class:on={h === hour}>{pad2(h)}</span>
  {/each}
</div>

<style>
  .hs {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    gap: 2px;
    touch-action: none;
    cursor: pointer;
    border-radius: 8px;
    user-select: none;
    -webkit-user-select: none;
    /* short screens draw thinner cells (36 px), the touch area stays 44 px: padding grows it, the negative margin keeps the layout */
    padding-block: max(0px, calc((44px - var(--hs-h, 40px)) / 2));
    margin-block: min(0px, calc((var(--hs-h, 40px) - 44px) / 2));
  }
  .hs i {
    position: relative;
    height: var(--hs-h, 40px);
    border-radius: 6px;
    display: grid;
    place-items: center;
    font: 700 12px/1 var(--font-sans);
    font-style: normal;
    font-variant-numeric: tabular-nums;
  }
  .hs i.wait {
    animation: wait 1.5s ease-in-out infinite;
  }
  @keyframes wait {
    50% {
      opacity: 0.55;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .hs i.wait {
      animation: none;
    }
  }
  /* a past day keeps its numbers under faint stripes; a closed day is flat grey */
  .hs.is-past i::before,
  .hs.is-closed i::before {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: repeating-linear-gradient(135deg, var(--past-stripe) 0 3px, transparent 3px 7px);
    pointer-events: none;
  }
  .hs.is-closed i {
    background: var(--surface-2);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .hs i.c0 {
    box-shadow: inset 0 0 0 1px var(--h0-line);
  }
  .hs i.on {
    z-index: 1;
    box-shadow: 0 0 0 2px var(--surface), 0 0 0 4.5px var(--s-ring);
  }
  .hs i.is-now::after {
    content: '';
    position: absolute;
    top: 3px;
    right: 3px;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: currentColor;
  }
  .ax {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    gap: 2px;
    margin-top: 4px;
    font-size: 12px;
    line-height: 14px;
    color: var(--muted);
    text-align: center;
  }
  .ax .on {
    color: var(--ink);
    font-weight: 800;
  }
</style>
