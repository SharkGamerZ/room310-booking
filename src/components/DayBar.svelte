<script lang="ts">
  /**
   * The phone's bottom day bar: five day chips and the Week button. Swiping the
   * chips sideways slides to the previous or next week in place and keeps the
   * same weekday selected; the chips of the neighbouring week come in with the
   * finger, and a small pill names the week's dates while it moves. Arrow keys
   * on the chips move one day (and cross into the next week at the edges).
   */
  import { addDays, dayNumber, weekRange, weekdayShort } from '../lib/dates';

  let {
    weeks,
    index,
    selected,
    today,
    closed,
    onDay,
    onWeek,
    onOpenWeek
  }: {
    /** Monday of every week the app can show. */
    weeks: string[];
    /** Index of the shown week. */
    index: number;
    /** Day to mark as the chosen one (the target day while a week is loading). */
    selected: string;
    today: string;
    /** Closed days (date to label) known for the shown week. */
    closed: Map<string, string>;
    onDay: (day: string) => void;
    /** Move to the previous (-1) or next (+1) week. */
    onWeek: (delta: -1 | 1) => void;
    onOpenWeek: () => void;
  } = $props();

  const OFFSETS = [0, 1, 2, 3, 4];

  const daysOf = (start: string | undefined): string[] => (start ? OFFSETS.map((offset) => addDays(start, offset)) : []);

  let panels = $derived([weeks[index - 1], weeks[index], weeks[index + 1]]);
  let view = $state<HTMLElement | null>(null);
  let dx = $state(0);
  let dragging = $state(false);
  let settling = $state(0 as -1 | 0 | 1);
  /** Week the pill names while the finger moves. */
  let aim = $derived(dx < -4 ? weeks[index + 1] : dx > 4 ? weeks[index - 1] : undefined);

  let down: { x: number; y: number; t: number; id: number; locked: boolean } | null = null;
  let swallow = false;

  function reduced(): boolean {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function onDown(event: PointerEvent): void {
    if (settling !== 0) return;
    swallow = false;
    down = { x: event.clientX, y: event.clientY, t: event.timeStamp, id: event.pointerId, locked: false };
  }

  function onMove(event: PointerEvent): void {
    if (!down) return;
    const mx = event.clientX - down.x;
    const my = event.clientY - down.y;
    if (!down.locked) {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      if (Math.abs(my) > Math.abs(mx)) {
        down = null;
        return;
      }
      down.locked = true;
      dragging = true;
      view?.setPointerCapture?.(down.id);
    }
    const blocked = (mx < 0 && !weeks[index + 1]) || (mx > 0 && !weeks[index - 1]);
    dx = blocked ? mx * 0.25 : mx;
  }

  function finish(commit: boolean): void {
    const width = view?.clientWidth ?? 300;
    const moved = dx;
    const fast = down ? Math.abs(moved) / Math.max(1, performance.now() - down.t) > 0.45 : false;
    down = null;
    dragging = false;
    const dir: -1 | 0 | 1 =
      commit && (Math.abs(moved) > Math.min(90, width * 0.22) || fast)
        ? moved < 0 && weeks[index + 1]
          ? 1
          : moved > 0 && weeks[index - 1]
            ? -1
            : 0
        : 0;
    if (dir === 0) {
      settling = 0;
      dx = 0;
      return;
    }
    swallow = true;
    if (reduced()) {
      dx = 0;
      onWeek(dir);
      return;
    }
    settling = dir;
    dx = -dir * width;
  }

  function onUp(): void {
    if (!down) return;
    const wasLocked = down.locked;
    if (wasLocked) swallow = true;
    finish(wasLocked);
  }

  function onTransitionEnd(event: TransitionEvent): void {
    if (event.target !== event.currentTarget || settling === 0) return;
    const dir = settling;
    settling = 0;
    dx = 0;
    onWeek(dir);
  }

  function onClickCapture(event: MouseEvent): void {
    if (!swallow) return;
    swallow = false;
    event.stopPropagation();
    event.preventDefault();
  }

  function onKey(event: KeyboardEvent): void {
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (!step) return;
    const chips = [...(view?.querySelectorAll<HTMLButtonElement>('.panel.cur .day') ?? [])];
    const at = chips.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    event.preventDefault();
    const next = chips[at + step];
    if (next) {
      next.focus();
      return;
    }
    if (weeks[index + step]) {
      onWeek(step as -1 | 1);
      requestAnimationFrame(() => {
        const fresh = view?.querySelectorAll<HTMLButtonElement>('.panel.cur .day');
        fresh?.[step > 0 ? 0 : fresh.length - 1]?.focus();
      });
    }
  }

  function dayKind(day: string): 'closed' | 'past' | 'open' {
    if (closed.has(day)) return 'closed';
    return day < today ? 'past' : 'open';
  }
  function label(day: string): string {
    const long = `${weekdayShort(day)} ${dayNumber(day)}`;
    const s = dayKind(day);
    return `${long}${day === today ? ', today' : ''}${s === 'closed' ? `, closed: ${closed.get(day)}` : s === 'past' ? ', past' : ''}`;
  }
</script>

<div class="drow">
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="view"
    role="group"
    aria-label="Day. Swipe sideways for another week"
    bind:this={view}
    onpointerdown={onDown}
    onpointermove={onMove}
    onpointerup={onUp}
    onpointercancel={() => finish(false)}
    onclickcapture={onClickCapture}
    onkeydown={onKey}
  >
    <div
      class="track"
      class:drag={dragging}
      class:settle={settling !== 0}
      style:transform={`translateX(calc(-33.3333% + ${dx}px))`}
      ontransitionend={onTransitionEnd}
    >
      {#each panels as start, slot (slot)}
        <div class="panel" class:cur={slot === 1} inert={slot !== 1 || undefined}>
          {#each daysOf(start) as day (day)}
            {@const s = dayKind(day)}
            <button
              type="button"
              class="day"
              class:is-today={day === today}
              class:is-past={s === 'past'}
              class:is-closed={s === 'closed'}
              aria-pressed={day === selected}
              aria-label={label(day)}
              title={s === 'closed' ? closed.get(day) : undefined}
              onclick={() => onDay(day)}
            >
              <small>{weekdayShort(day)}</small><b>{dayNumber(day)}</b>
            </button>
          {/each}
        </div>
      {/each}
    </div>
  </div>
  {#if dragging && aim}<span class="range" aria-hidden="true">{weekRange(aim)}</span>{/if}
  <button class="wkbtn" type="button" aria-haspopup="dialog" onclick={onOpenWeek}>
    <svg viewBox="0 0 18 14" aria-hidden="true"
      ><g fill="currentColor"
        ><rect x="0" y="0" width="5" height="3.5" rx="1" opacity=".45" /><rect x="6.5" y="0" width="5" height="3.5" rx="1" opacity=".8" /><rect x="13" y="0" width="5" height="3.5" rx="1" opacity=".6" /><rect x="0" y="5.25" width="5" height="3.5" rx="1" /><rect x="6.5" y="5.25" width="5" height="3.5" rx="1" opacity=".6" /><rect x="13" y="5.25" width="5" height="3.5" rx="1" opacity=".9" /><rect x="0" y="10.5" width="5" height="3.5" rx="1" opacity=".7" /><rect x="6.5" y="10.5" width="5" height="3.5" rx="1" opacity=".35" /><rect x="13" y="10.5" width="5" height="3.5" rx="1" opacity=".55" /></g
      ></svg
    >Week
  </button>
</div>

<style>
  .drow {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 60px;
    gap: 4px;
    margin-top: 8px;
  }
  .view {
    position: relative;
    overflow: hidden;
    touch-action: pan-y;
    user-select: none;
    -webkit-user-select: none;
    border-radius: 10px;
  }
  .track {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    width: 300%;
    will-change: transform;
  }
  .track.settle {
    transition: transform 240ms var(--ease-sheet-in);
  }
  .panel {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 4px;
    /* the chips of the neighbouring week sit one gap beyond the edge */
    padding: 0 2px;
  }
  .day {
    position: relative;
    height: 44px;
    border: 1px solid var(--line);
    background: var(--surface-2);
    border-radius: 10px;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
    padding: 0;
    color: var(--ink);
    overflow: hidden;
  }
  .day small {
    font-size: 12px;
    line-height: 14px;
    color: var(--muted);
    font-weight: 500;
  }
  .day b {
    font: 700 16px/18px var(--font-serif);
  }
  .day[aria-pressed='true'] {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent);
  }
  .day[aria-pressed='true'] small {
    color: var(--on-accent);
  }
  .day.is-today::after {
    content: '';
    position: absolute;
    top: 5px;
    right: 5px;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: currentColor;
  }
  /* past: flat, striped, quiet. closed: dashed edge as well. */
  .day.is-past,
  .day.is-closed {
    background-color: var(--surface);
    background-image: repeating-linear-gradient(135deg, var(--past-stripe) 0 3px, transparent 3px 7px);
    color: var(--muted);
  }
  .day.is-past b,
  .day.is-closed b {
    font-weight: 600;
  }
  .day.is-closed {
    border-style: dashed;
    border-color: var(--line-strong);
  }
  .day.is-past[aria-pressed='true'],
  .day.is-closed[aria-pressed='true'] {
    background-color: var(--surface-2);
    border-color: var(--ink);
    border-style: solid;
    border-width: 2px;
    color: var(--ink);
  }
  .day.is-past[aria-pressed='true'] small,
  .day.is-closed[aria-pressed='true'] small {
    color: var(--muted);
  }
  .range {
    position: absolute;
    left: 50%;
    top: -38px;
    transform: translateX(-50%);
    padding: 4px 12px;
    border-radius: 999px;
    background: var(--raised);
    color: var(--ink);
    box-shadow: var(--shadow-pop);
    font: 700 13px/18px var(--font-sans);
    white-space: nowrap;
    pointer-events: none;
    z-index: 4;
  }
  .wkbtn {
    height: 44px;
    border: 1px solid var(--line-strong);
    background: var(--surface);
    border-radius: 10px;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    padding: 0;
    font: 700 12px/14px var(--font-sans);
    color: var(--ink);
  }
  .wkbtn svg {
    width: 18px;
    height: 14px;
  }
  @media (prefers-reduced-motion: reduce) {
    .track.settle {
      transition: none;
    }
  }
</style>
