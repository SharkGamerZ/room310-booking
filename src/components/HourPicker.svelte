<script lang="ts">
  /**
   * The seat's day as a strip of hour cells, and the booking control.
   *
   * Gestures (pointer events with capture: a mouse and a finger behave the
   * same; only the strip has touch-action: none, so the page scrolls elsewhere):
   *   press a handle and drag   one end of that range moves, the other stays
   *   drag inside a range       the whole range slides, keeping its length
   *   press free hours          a new range (a second one when one exists);
   *                             ranges that touch merge
   *   the x on a range          takes that range out
   * Keyboard: arrows move the cursor, shift+arrows grow or shrink the range
   * under it, space adds or removes the hour, Delete removes the range, Enter
   * books. Everything snaps to whole hours and stops at taken hours.
   */
  import {
    FIRST_HOUR,
    HOUR_COUNT,
    activeSel,
    baseForNew,
    dragNew,
    firstPickable,
    groupsOf,
    hitTest,
    keyExtend,
    keyRemove,
    makePick,
    moveCursor,
    moveRange,
    pickGroup,
    removeRange,
    resizeEdge,
    samePick,
    selHours,
    selText,
    toggleHour,
    type Cell,
    type Pick,
    type Sel
  } from '../lib/booking';
  import { DAY_END_HOUR } from '../../worker/rules';
  import { pad2 } from '../lib/plan';

  let {
    cells,
    pick,
    nowHour = null,
    readOnly = false,
    label,
    onPick,
    onEnter
  }: {
    cells: Cell[];
    pick: Pick;
    /** Current hour on this day, else null. */
    nowHour?: number | null;
    /** Past days and closed hours: nothing can be picked. */
    readOnly?: boolean;
    label: string;
    onPick: (next: Pick) => void;
    onEnter?: () => void;
  } = $props();

  let box = $state<HTMLDivElement | null>(null);
  let groups = $derived(groupsOf(cells));
  let ranges = $derived(pick.ranges);
  /** Your own booking: selected whole, no handles, no second range. */
  let whole = $derived((pickGroup(groups, pick) ?? '').startsWith('own:'));
  let cursor = $state<number | null>(null);
  let focused = $state(false);
  /** What the pointer is holding, for the lift. */
  let held = $state<{ type: 'new' | 'edge' | 'move'; edge?: 'start' | 'end' } | null>(null);
  /** Cursor shape for a mouse hovering the strip. */
  let hover = $state<'default' | 'grab' | 'grabbing' | 'move' | 'pointer' | 'not-allowed'>('pointer');

  type Drag =
    | { type: 'new'; base: Sel[]; anchor: number }
    | { type: 'edge'; edge: 'start' | 'end'; index: number; start: Sel[]; pressHour: number; outside: boolean; moved: boolean }
    | { type: 'move'; index: number; start: Sel[]; pressHour: number; moved: boolean };
  let drag: Drag | null = null;

  const AXIS = (() => {
    const hours: number[] = [];
    for (let hour = FIRST_HOUR; hour <= DAY_END_HOUR; hour += 2) hours.push(hour);
    if (hours[hours.length - 1] !== DAY_END_HOUR) hours.push(DAY_END_HOUR);
    return hours;
  })();

  function geometry(): { left: number; width: number } {
    const rect = box?.getBoundingClientRect();
    return { left: rect?.left ?? 0, width: rect?.width ?? 0 };
  }

  function hourAt(clientX: number): number {
    const { left, width } = geometry();
    if (width === 0) return FIRST_HOUR;
    return FIRST_HOUR + Math.max(0, Math.min(HOUR_COUNT - 1, Math.floor(((clientX - left) / width) * HOUR_COUNT)));
  }

  function publish(next: Pick | null, at: number | null = null): void {
    if (!next || samePick(next, pick)) return;
    onPick(next);
    if (at !== null) cursor = at;
  }

  /** The target under a press, with the suggestion's body counting as empty hours. */
  function targetAt(clientX: number) {
    const { left, width } = geometry();
    const grabbable = ranges.length > 0 && !whole;
    const hit = hitTest(whole ? [] : ranges, clientX - left, width, grabbable);
    // The app's own suggestion: only its inner handles grab; beside it or inside it a press starts the person's own range.
    if (pick.fresh && (hit.kind === 'body' || (hit.kind === 'handle' && hit.outside))) {
      return { kind: 'hour' as const, hour: hourAt(clientX) };
    }
    return hit;
  }

  function onPointerDown(event: PointerEvent): void {
    if (readOnly || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const hit = targetAt(event.clientX);
    const hour = hourAt(event.clientX);
    if (hit.kind === 'handle') {
      drag = { type: 'edge', edge: hit.edge, index: hit.index, start: ranges, pressHour: hour, outside: hit.outside, moved: false };
      held = { type: 'edge', edge: hit.edge };
      publish({ ...pick, active: hit.index, fresh: false });
    } else if (hit.kind === 'body') {
      drag = { type: 'move', index: hit.index, start: ranges, pressHour: hour, moved: false };
      held = { type: 'move' };
      publish({ ...pick, active: hit.index, fresh: false });
    } else {
      const base = baseForNew(groups, pick, hit.hour);
      if (base === null) return; // taken or passed
      drag = { type: 'new', base, anchor: hit.hour };
      held = { type: 'new' };
      publish(dragNew(groups, base, hit.hour, hit.hour), hit.hour);
    }
    hover = drag.type === 'move' ? 'move' : 'grabbing';
    box?.setPointerCapture?.(event.pointerId);
    event.preventDefault();
    focused = false;
    box?.focus({ preventScroll: true });
  }

  function onPointerMove(event: PointerEvent): void {
    if (!drag) {
      if (event.pointerType === 'mouse' && !readOnly) {
        const hit = targetAt(event.clientX);
        hover =
          hit.kind === 'handle'
            ? 'grab'
            : hit.kind === 'body'
              ? whole
                ? 'pointer'
                : 'move'
              : groups[hit.hour - FIRST_HOUR] === null
                ? 'not-allowed'
                : 'pointer';
      }
      return;
    }
    // A release that never reached us (focus lost, released outside the window) must not leave a stuck drag.
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      end();
      return;
    }
    const hour = hourAt(event.clientX);
    if (drag.type === 'new') {
      publish(dragNew(groups, drag.base, drag.anchor, hour), hour);
    } else if (drag.type === 'edge') {
      if (hour !== drag.pressHour) drag.moved = true;
      const next = resizeEdge(groups, drag.start, drag.index, drag.edge, hour);
      publish(next);
      const sel = activeSel(next);
      if (sel) cursor = drag.edge === 'start' ? sel.start : sel.end - 1;
    } else {
      if (hour !== drag.pressHour) drag.moved = true;
      const next = moveRange(groups, drag.start, drag.index, hour - drag.pressHour);
      publish(next);
      const sel = activeSel(next);
      if (sel) cursor = sel.start;
    }
  }

  function end(): void {
    drag = null;
    held = null;
    hover = 'pointer';
  }

  function onPointerUp(event: PointerEvent): void {
    if (drag?.type === 'edge' && !drag.moved && drag.outside) {
      // A tap beside an end pulls that end to the tapped hour.
      const hour = hourAt(event.clientX);
      publish(resizeEdge(groups, drag.start, drag.index, drag.edge, hour), hour);
    }
    end();
  }

  function remove(index: number): void {
    onPick(removeRange(pick, index));
    box?.focus({ preventScroll: true });
  }

  function onKeydown(event: KeyboardEvent): void {
    if (readOnly) return;
    focused = true;
    const dir = event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -1 : event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1 : 0;
    const at = cursor ?? activeSel(pick)?.start ?? firstPickable(groups) ?? FIRST_HOUR;
    if (dir !== 0) {
      event.preventDefault();
      if (event.shiftKey) {
        const out = keyExtend(groups, pick, at, dir === 1 ? 1 : -1);
        cursor = out.cursor;
        publish(out.pick);
      } else {
        cursor = moveCursor(groups, at, dir === 1 ? 1 : -1);
      }
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const list = groups.map((group, index) => (group === null ? -1 : FIRST_HOUR + index)).filter((hour) => hour >= 0);
      const hour = event.key === 'Home' ? list[0] : list[list.length - 1];
      if (hour !== undefined) cursor = hour;
    } else if (event.key === ' ') {
      event.preventDefault();
      publish(toggleHour(groups, pick, at), at);
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      publish(keyRemove(pick, cursor));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      onEnter?.();
    }
  }

  function onFocus(): void {
    // The cursor ring is for the keyboard only; a pointer press also focuses the strip.
    focused = box?.matches(':focus-visible') ?? false;
    cursor = cursor ?? activeSel(pick)?.start ?? firstPickable(groups);
  }

  const gap = 'var(--hp-gap)';
  const at = (hour: number): string => `calc((100% + ${gap}) / ${HOUR_COUNT} * ${hour - FIRST_HOUR})`;
  const spanStyle = (range: Sel): string =>
    `left: ${at(range.start)}; width: calc((100% + ${gap}) / ${HOUR_COUNT} * ${selHours(range)} - ${gap});`;
  const rmStyle = (range: Sel): string => `left: ${at(range.start)};`;

  function inRange(hour: number): boolean {
    return ranges.some((range) => hour >= range.start && hour < range.end);
  }
</script>

<div class="hp" class:ro={readOnly} class:holding={held !== null} style:--hp-n={HOUR_COUNT}>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="strip"
    class:fresh={pick.fresh}
    class:kb={focused}
    bind:this={box}
    role="listbox"
    tabindex={readOnly ? -1 : 0}
    aria-label={label}
    aria-multiselectable="true"
    aria-orientation="horizontal"
    aria-activedescendant={focused && cursor !== null ? `hp-${cursor}` : undefined}
    aria-readonly={readOnly ? 'true' : undefined}
    style:cursor={readOnly ? 'default' : hover}
    onpointerdown={onPointerDown}
    onpointermove={onPointerMove}
    onpointerup={onPointerUp}
    onpointercancel={end}
    onkeydown={onKeydown}
    onfocus={onFocus}
    onblur={() => (focused = false)}
  >
    {#each cells as cell (cell.hour)}
      <div
        id={`hp-${cell.hour}`}
        class="c k-{cell.kind}"
        class:cur={focused && cursor === cell.hour}
        class:now={cell.hour === nowHour}
        class:can={cell.group !== null}
        class:picked={inRange(cell.hour)}
        role="option"
        aria-selected={inRange(cell.hour)}
        aria-disabled={cell.group === null ? 'true' : undefined}
        aria-label={cell.label}
        title={cell.label}
      >
        {#if cell.kind === 'taken'}
          <b>{cell.initial}</b>
        {:else if cell.kind === 'mine' || cell.kind === 'present'}
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m2.5 6.4 2.3 2.3 4.7-5" /></svg>
        {/if}
      </div>
    {/each}

    {#each ranges as range, index (range.start)}
      <div
        class="span"
        class:whole
        class:active={index === pick.active && ranges.length > 1}
        class:lift={held !== null && index === pick.active}
        style={spanStyle(range)}
        aria-hidden="true"
      >
        {#if selHours(range) >= 3}<span class="len">{selHours(range)} h</span>{/if}
        {#if !whole && !readOnly}
          <i class="grip start" class:hold={held?.type === 'edge' && held.edge === 'start' && index === pick.active}></i>
          <i class="grip end" class:hold={held?.type === 'edge' && held.edge === 'end' && index === pick.active}></i>
        {/if}
      </div>
    {/each}
  </div>

  {#if !whole && !readOnly}
    {#each ranges as range, index (range.start)}
      <button
        class="rm"
        type="button"
        style={rmStyle(range)}
        aria-label={`Remove ${selText(range)}`}
        title={`Remove ${selText(range)}`}
        onclick={() => remove(index)}
      >
        <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2.2 2.2l5.6 5.6M7.8 2.2 2.2 7.8" /></svg>
      </button>
    {/each}
  {/if}

  <div class="axis" aria-hidden="true">
    {#each AXIS as hour, index}
      <span
        class:first={index === 0}
        class:last={hour === DAY_END_HOUR}
        style:left={`calc((100% + var(--hp-gap)) / ${HOUR_COUNT} * ${hour - FIRST_HOUR} - var(--hp-gap) / 2)`}>{pad2(hour)}</span
      >
    {/each}
  </div>
</div>

<style>
  .hp {
    --hp-gap: 3px;
    --hp-h: 48px;
    position: relative;
    height: calc(var(--hp-h) + 20px);
    min-width: 0;
  }
  .strip {
    position: relative;
    display: grid;
    grid-template-columns: repeat(var(--hp-n), minmax(0, 1fr));
    gap: var(--hp-gap);
    height: var(--hp-h);
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    outline: none;
    border-radius: 10px;
  }
  .strip.kb:focus-visible {
    outline: 3px solid var(--focus);
    outline-offset: 3px;
  }
  .c {
    position: relative;
    display: grid;
    place-items: center;
    border-radius: 7px;
    box-shadow: inset 0 0 0 1.5px var(--s-free-line);
    background: var(--s-free);
    font: 700 13px/1 var(--font-sans);
    color: var(--s-free-ink);
  }
  .c b {
    font: inherit;
  }
  .c svg {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.9;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .c.can:hover {
    box-shadow: inset 0 0 0 2.5px var(--s-free-line);
  }
  /* taken by someone else: dark neutral, hatched, with the initial (never the brand red) */
  .c.k-taken {
    background: var(--b-taken);
    background-image: repeating-linear-gradient(135deg, var(--b-hatch) 0 2px, transparent 2px 7px);
    box-shadow: inset 0 0 0 1px var(--b-taken-line);
    color: var(--b-taken-ink);
  }
  .c.k-taken b {
    font-size: 14px;
    text-shadow: 0 0 3px var(--b-taken);
  }
  .c.k-mine,
  .c.k-present {
    background: var(--accent-soft);
    box-shadow: inset 0 0 0 1.5px var(--accent);
    color: var(--accent-soft-ink);
  }
  .c.k-released {
    background: var(--s-free);
    box-shadow: none;
    outline: 1.5px dashed var(--s-free-line);
    outline-offset: -1.5px;
  }
  .c.k-past {
    background: var(--b-past);
    background-image: repeating-linear-gradient(135deg, transparent 0 4px, rgba(128, 128, 128, 0.16) 4px 5px);
    box-shadow: none;
    color: var(--b-past-ink);
  }
  /* a free hour you picked: the span above covers it; keep the hour readable if the span is hidden */
  .c.picked.k-free {
    box-shadow: none;
  }
  .c.cur::before {
    content: '';
    position: absolute;
    inset: -3px;
    z-index: 3;
    border: 2.5px solid var(--focus);
    border-radius: 9px;
    pointer-events: none;
  }
  .c.now::after {
    content: '';
    position: absolute;
    top: 4px;
    right: 4px;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: currentColor;
  }

  /* a picked range */
  .span {
    position: absolute;
    top: -3px;
    bottom: -3px;
    z-index: 1;
    display: grid;
    place-items: center;
    border-radius: 10px;
    background: var(--accent);
    box-shadow: 0 0 0 2px var(--surface), 0 3px 10px rgba(20, 40, 40, 0.28);
    pointer-events: none;
    color: var(--on-accent);
    transition:
      transform 0.12s ease,
      box-shadow 0.12s ease;
  }
  .span.whole {
    background: var(--accent-soft);
    box-shadow: 0 0 0 2px var(--accent);
    color: var(--accent-soft-ink);
  }
  .span.lift {
    z-index: 2;
    transform: translateY(-3px);
    box-shadow: 0 0 0 2px var(--surface), 0 10px 18px rgba(20, 40, 40, 0.38);
  }
  .len {
    font: 700 13px/1 var(--font-sans);
    font-variant-numeric: tabular-nums;
  }

  /* the two handles: a visible tab inside each end (the real hit zone is wider, see hitTest) */
  .grip {
    position: absolute;
    top: 0;
    bottom: 0;
    width: min(14px, 34%);
    background: var(--accent-hover);
    transition: transform 0.12s ease;
  }
  .grip.start {
    left: 0;
    border-radius: 10px 4px 4px 10px;
    transform-origin: left center;
  }
  .grip.end {
    right: 0;
    border-radius: 4px 10px 10px 4px;
    transform-origin: right center;
  }
  .grip::before {
    content: '';
    position: absolute;
    top: 50%;
    left: 50%;
    width: 4px;
    height: 20px;
    transform: translate(-50%, -50%);
    border-radius: 2px;
    border-left: 1.5px solid var(--on-accent);
    border-right: 1.5px solid var(--on-accent);
    opacity: 0.9;
  }
  .span.whole .grip {
    display: none;
  }
  .grip.hold {
    transform: scaleX(1.35) scaleY(1.12);
    background: var(--on-accent);
  }
  .grip.hold::before {
    border-color: var(--accent);
  }

  /* x on each range: a 44 px target above its top left corner (the right side of the sheet header has the close button) */
  .rm {
    position: absolute;
    z-index: 4;
    top: -42px;
    width: 44px;
    height: 44px;
    margin-left: -4px;
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
    color: var(--ink);
  }
  .rm::before {
    content: '';
    position: absolute;
    top: 14px;
    left: 4px;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--surface);
    box-shadow:
      0 0 0 1.5px var(--accent),
      0 2px 5px rgba(20, 40, 40, 0.3);
  }
  .rm svg {
    position: absolute;
    top: 20px;
    left: 10px;
    width: 10px;
    height: 10px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
  }
  .rm:hover::before {
    background: var(--danger-soft);
    box-shadow:
      0 0 0 1.5px var(--danger),
      0 2px 5px rgba(20, 40, 40, 0.3);
  }
  .rm:focus-visible {
    outline: 3px solid var(--focus);
    outline-offset: -2px;
    border-radius: 8px;
  }
  .holding .rm {
    pointer-events: none;
    opacity: 0.35;
  }

  .axis {
    position: relative;
    height: 16px;
    margin-top: 4px;
    font-size: 12px;
    line-height: 16px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .axis span {
    position: absolute;
    top: 0;
    transform: translateX(-50%);
  }
  .axis span.first {
    transform: none;
    margin-left: calc(var(--hp-gap) / 2);
  }
  .axis span.last {
    transform: translateX(-100%);
    margin-left: calc(var(--hp-gap) / -2);
  }

  @media (prefers-reduced-motion: reduce) {
    .span,
    .grip {
      transition: none;
    }
  }
</style>
