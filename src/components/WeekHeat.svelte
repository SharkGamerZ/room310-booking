<script lang="ts">
  import { dayNumber, weekdayShort } from '../lib/dates';
  import { PLAN_HOURS, hourLabel, pad2, type WhoEntry } from '../lib/plan';

  let {
    days,
    heat,
    today,
    nowHour,
    day,
    hour,
    variant,
    closed,
    who,
    onPick,
    onPreview
  }: {
    days: string[];
    heat: number[][];
    today: string;
    /** Current hour when it is inside the opening hours, else null. */
    nowHour: number | null;
    day: string;
    hour: number;
    /** card = desktop (hover tooltip), sheet = phone (press and hold preview). */
    variant: 'card' | 'sheet';
    /** Closed days (date to label): their column is grey and empty. */
    closed: Map<string, string>;
    who: (date: string, hour: number) => WhoEntry[];
    onPick: (date: string, hour: number) => void;
    onPreview?: (cell: { date: string; hour: number } | null) => void;
  } = $props();

  let wrap = $state<HTMLDivElement | null>(null);
  let tip = $state<{ date: string; hour: number; left: number; top: number } | null>(null);
  let tipEl = $state<HTMLDivElement | null>(null);
  let preview = $state<{ date: string; hour: number } | null>(null);

  /** Text colour for a step of the ramp (AA on every step, light and dark). */
  const ink = (count: number): string => `var(--hk${Math.min(10, Math.max(0, count))})`;

  function cellLabel(date: string, h: number, count: number): string {
    const why = closed.get(date);
    if (why) return `${weekdayShort(date)} ${dayNumber(date)}, ${hourLabel(h)}: closed, ${why}`;
    const now = date === today && h === nowHour;
    return `${weekdayShort(date)} ${dayNumber(date)}, ${hourLabel(h)} to ${hourLabel(h + 1)}: ${count} ${count === 1 ? 'person' : 'people'}${now ? ', now' : ''}`;
  }

  /** Cell just clicked: no tooltip on it until the pointer moves to another cell. */
  let hushed: string | null = null;

  function showTip(target: HTMLElement): void {
    if (variant !== 'card' || !wrap) return;
    const date = target.dataset.d ?? '';
    const h = Number(target.dataset.h);
    const key = `${date}|${h}`;
    if (key === hushed) return;
    hushed = null;
    const card = wrap.getBoundingClientRect();
    const cell = target.getBoundingClientRect();
    tip = { date, hour: h, left: cell.left - card.left + cell.width / 2, top: cell.top - card.top };
    requestAnimationFrame(() => {
      if (!tip || !tipEl || !wrap) return;
      const width = tipEl.offsetWidth;
      const height = tipEl.offsetHeight;
      let left = cell.left - card.left + cell.width / 2 - width / 2;
      left = Math.max(0, Math.min(left, card.width - width));
      let top = cell.top - card.top - height - 8;
      if (top < -card.top + 4) top = cell.bottom - card.top + 8;
      tip = { date, hour: h, left, top };
    });
  }

  function setPreview(cell: HTMLElement | null): void {
    const next = cell ? { date: cell.dataset.d ?? '', hour: Number(cell.dataset.h) } : null;
    if (next?.date === preview?.date && next?.hour === preview?.hour) return;
    preview = next;
    onPreview?.(next);
  }

  function onClick(event: MouseEvent): void {
    const cell = (event.target as Element).closest<HTMLElement>('.hm-cell');
    if (!cell) return;
    if (variant === 'sheet') {
      // Phone: the first tap picks a cell and says who is in; the same cell again shows it on the map.
      const same = preview?.date === cell.dataset.d && preview?.hour === Number(cell.dataset.h);
      if (!same) {
        setPreview(cell);
        return;
      }
    }
    tip = null;
    hushed = `${cell.dataset.d ?? ''}|${cell.dataset.h}`;
    onPick(cell.dataset.d ?? '', Number(cell.dataset.h));
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<!-- svelte-ignore a11y_click_events_have_key_events -->
<div
  class="hm v-{variant}"
  bind:this={wrap}
  onmouseover={(event) => {
    const cell = (event.target as Element).closest<HTMLElement>('.hm-cell');
    if (cell) showTip(cell);
  }}
  onmouseleave={() => {
    tip = null;
    hushed = null;
  }}
  onfocusin={(event) => {
    const cell = (event.target as Element).closest<HTMLElement>('.hm-cell');
    if (cell && variant === 'card') showTip(cell);
  }}
  onfocusout={() => {
    tip = null;
  }}
  onclick={onClick}
>
  {#snippet cell(date: string, h: number, col: number, row: number)}
    {@const count = heat[col]?.[row] ?? 0}
    {@const now = date === today && h === nowHour}
    {@const sel = date === day && h === hour}
    {@const shut = closed.has(date)}
    <button
      type="button"
      class="hm-cell c{count}"
      class:c0={count === 0}
      class:is-now={now}
      class:is-sel={sel}
      class:is-prev={preview?.date === date && preview?.hour === h}
      class:is-shut={shut}
      class:is-past={!shut && date < today}
      data-d={date}
      data-h={h}
      style:background={shut ? undefined : `var(--h${Math.min(10, count)})`}
      style:color={shut ? undefined : ink(count)}
      aria-current={sel ? 'true' : undefined}
      aria-label={cellLabel(date, h, count)}>{shut ? '' : count}</button
    >
  {/snippet}

  {#if variant === 'card'}
    <!-- desktop: days down, hours across (short enough to fit beside the map) -->
    <div class="hm-grid t">
      <div></div>
      {#each PLAN_HOURS as h}
        <div class="hm-hr" class:is-now={h === nowHour && days.includes(today)}>{pad2(h)}</div>
      {/each}
      {#each days as date, col}
        <div class="hm-day" class:is-today={date === today} class:is-closed={closed.has(date)} class:is-past={date < today}>
          <span>{weekdayShort(date)} {dayNumber(date)}</span>
          <em class:why={date !== today || closed.has(date)} title={closed.get(date)}>{closed.get(date) ?? (date === today ? 'Today' : date < today ? 'Past' : '\u00a0')}</em>
        </div>
        {#each PLAN_HOURS as h, row}{@render cell(date, h, col, row)}{/each}
      {/each}
    </div>
  {:else}
    <div class="hm-grid">
      <div></div>
      {#each days as date}
        <div class="hm-day" class:is-today={date === today} class:is-closed={closed.has(date)} class:is-past={date < today}>
          <span>{weekdayShort(date)} {dayNumber(date)}</span>
          {#if closed.has(date)}<strong class="shut" title={closed.get(date)}>Closed</strong><em class="why" title={closed.get(date)}>{closed.get(date)}</em>{/if}
        </div>
      {/each}
      {#each PLAN_HOURS as h, row}
        <div class="hm-hr" class:is-now={h === nowHour && days.includes(today)}>{pad2(h)}:00</div>
        {#each days as date, col}{@render cell(date, h, col, row)}{/each}
      {/each}
    </div>
  {/if}

  {#if tip && variant === 'card'}
    {@const list = who(tip.date, tip.hour)}
    <div class="tip" role="tooltip" bind:this={tipEl} style:left={`${tip.left}px`} style:top={`${tip.top}px`}>
      <b>{weekdayShort(tip.date)} {dayNumber(tip.date)} · {hourLabel(tip.hour)}–{hourLabel(tip.hour + 1)}</b>
      <span class="n">{list.length ? `${list.length} of 10 seats taken` : 'Nobody in'}</span>
      {#if list.length}
        <ul>
          {#each list as person}
            <li class:you={person.me}><i>{person.seat}</i>{person.me ? 'You' : person.name}</li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}
</div>

<style>
  .hm {
    position: relative;
  }
  .hm-grid {
    display: grid;
    grid-template-columns: 42px repeat(5, minmax(0, 1fr));
    gap: 4px;
  }
  /* phone sheet: every cell is at least 44 px tall, the grid scrolls inside the sheet */
  .v-sheet {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 4px 6px 6px 0;
  }
  .v-sheet .hm-day {
    position: sticky;
    top: -4px;
    z-index: 3;
    background: var(--surface);
  }
  /* a closed day names its reason under the date, up to two lines (the full text is the tooltip) */
  .v-sheet .hm-day em.why {
    margin-top: 1px;
    font-size: 10px;
    line-height: 11px;
    letter-spacing: -0.01em;
    white-space: normal;
    overflow-wrap: break-word;
    hyphens: auto;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
  }
  .v-sheet .hm-day strong.shut {
    display: block;
    font: 700 11px/13px var(--font-sans);
    letter-spacing: 0.02em;
    color: var(--ink);
  }
  .v-sheet .hm-grid {
    grid-template-columns: 44px repeat(5, minmax(0, 1fr));
    grid-template-rows: auto repeat(12, 44px);
  }
  .hm-grid.t {
    grid-template-columns: 78px repeat(12, minmax(0, 1fr));
    gap: 3px;
  }
  .t .hm-hr {
    justify-content: center;
    font-size: 12px;
  }
  .t .hm-hr.is-now::after {
    display: none;
  }
  .t .hm-hr.is-now {
    color: var(--ink);
    font-weight: 800;
  }
  .t .hm-day {
    display: flex;
    flex-direction: column;
    justify-content: center;
    text-align: left;
    padding: 0;
    min-width: 0;
  }
  .t .hm-day span {
    font-size: 13px;
    line-height: 16px;
  }
  .t .hm-day em {
    font-size: 11px;
    line-height: 13px;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .t .hm-day.is-today span {
    border-bottom: 0;
    color: var(--accent-soft-ink);
  }
  /* taller screens give the five rows more height (30 px at the 800 px design height, up to 52 px) */
  .t .hm-cell {
    height: clamp(30px, calc(30px + (100dvh - 800px) * 0.07), 52px);
    font-size: 12px;
  }
  .hm-day {
    text-align: center;
    padding: 0 0 4px;
    line-height: 16px;
  }
  .hm-day span {
    font: 700 14px/18px var(--font-serif);
  }
  .hm-day em {
    display: block;
    font-style: normal;
    font-size: 12px;
    line-height: 14px;
    font-weight: 700;
    color: var(--accent-soft-ink);
  }
  .hm-day.is-today span {
    border-bottom: 2px solid var(--accent);
    padding-bottom: 1px;
  }
  .hm-hr {
    font-size: 12px;
    line-height: 1;
    display: flex;
    align-items: center;
    gap: 4px;
    color: var(--muted);
  }
  .hm-hr.is-now {
    color: var(--ink);
    font-weight: 700;
  }
  .hm-hr.is-now::after {
    content: '';
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: currentColor;
  }
  .hm-cell {
    position: relative;
    border: 0;
    height: 26px;
    padding: 0;
    border-radius: 6px;
    cursor: pointer;
    font: 700 13px/1 var(--font-sans);
    font-variant-numeric: tabular-nums;
  }
  .v-sheet .hm-cell {
    height: 44px;
    min-width: 44px;
  }
  .hm-cell:hover {
    box-shadow: 0 0 0 2px var(--surface), 0 0 0 3px var(--line-strong);
  }
  /* closed: flat grey, no number. past: the numbers stay under faint stripes. */
  .hm-cell.is-shut {
    background: var(--surface-2);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .hm-cell.is-shut,
  .hm-cell.is-past {
    background-image: repeating-linear-gradient(135deg, var(--past-stripe) 0 3px, transparent 3px 7px);
  }
  .hm-day.is-past:not(.is-closed) span,
  .hm-day.is-closed span {
    color: var(--muted);
  }
  .hm-day em.why {
    color: var(--muted);
    font-weight: 600;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hm-cell.c0 {
    box-shadow: inset 0 0 0 1px var(--h0-line);
  }
  .hm-cell.is-now::after {
    content: '';
    position: absolute;
    top: 4px;
    right: 4px;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: currentColor;
  }
  .hm-cell.is-sel {
    z-index: 2;
    box-shadow: 0 0 0 2px var(--surface), 0 0 0 4.5px var(--s-ring);
  }
  .hm-cell.c0.is-sel {
    box-shadow: inset 0 0 0 1px var(--h0-line), 0 0 0 2px var(--surface), 0 0 0 4.5px var(--s-ring);
  }
  .hm-cell.is-prev {
    z-index: 3;
    box-shadow: 0 0 0 2px var(--surface), 0 0 0 4.5px var(--focus);
  }
  @media (max-width: 959px) {
    .v-card .hm-cell {
      height: 40px;
    }
  }
  .tip {
    position: absolute;
    z-index: 30;
    width: 236px;
    padding: 10px 12px;
    font-size: 13px;
    line-height: 18px;
    pointer-events: none;
    background: var(--raised);
    color: var(--ink);
    border-radius: 12px;
    box-shadow: var(--shadow-pop), inset 0 0 0 1px var(--card-edge);
  }
  .tip b {
    display: block;
    font-family: var(--font-serif);
    font-size: 14px;
  }
  .tip .n {
    font-size: 12px;
    color: var(--muted);
  }
  .tip ul {
    margin: 6px 0 0;
    padding: 0;
    list-style: none;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 2px 10px;
  }
  .tip li {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .tip li i {
    font-style: normal;
    font-family: var(--font-serif);
    font-weight: 700;
    display: inline-block;
    min-width: 20px;
  }
  .tip li.you {
    color: var(--accent-soft-ink);
    font-weight: 700;
  }
</style>
