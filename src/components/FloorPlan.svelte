<script lang="ts">
  import { untrack } from 'svelte';
  import { planGeometry, planPoint, referenceFit, windowOpening, type PlanMode, type PlanRect } from '../lib/plan-geometry';
  import type { PlanKind, PlanSeat } from '../lib/plan';
  import type { Daylight } from '../lib/daylight';
  import { sunPatch, sunState, WINDOW_HALF_ANGLE, MIN_ELEVATION } from '../lib/sun';
  import { personColor, type ColorOverrides } from '../lib/people-colors';

  let {
    mode,
    scale,
    seats,
    selected,
    label,
    seatLabel,
    onSelect,
    daylight,
    date,
    hour,
    live = false,
    usualSeat = null,
    focusName = null,
    celebrate = null,
    colors = undefined
  }: {
    mode: PlanMode;
    /**
     * CSS pixels per unit of the page's reference box (624 units wide on
     * desktop, 474 x 624 in the phone stage). The plan fits that box whatever
     * its own aspect is, so a wider plan only needs a wider parent.
     */
    scale: number;
    seats: PlanSeat[];
    selected: number | null;
    /** Accessible name of the whole plan. */
    label: string;
    /** Accessible name and title of one seat. */
    seatLabel: (seat: PlanSeat) => string;
    onSelect: (seat: number) => void;
    /** Window light for the hour shown. */
    daylight?: Daylight;
    /** Selected day (YYYY-MM-DD) and hour (08 to 19): the sun patch follows them. */
    date?: string;
    hour?: number;
    /** The plan shows the current hour of today: people in the room get a soft pulse. */
    live?: boolean;
    /** The viewer's usual seat, starred while it is free. */
    usualSeat?: number | null;
    /** A person picked in the people list: their seat stays bright, the rest fades. */
    focusName?: string | null;
    /** Seat that was just booked: plays the confirmation once. */
    celebrate?: number | null;
    /** Colours people chose for themselves (name to slot); the rest keep the automatic one. */
    colors?: ColorOverrides;
  } = $props();

  const NS = 'non-scaling-stroke';
  let geometry = $derived(planGeometry[mode]);
  let vb = $derived(geometry.viewBox);
  let sc = $derived((scale > 0 ? scale : 1) * referenceFit(mode));
  const uid = `p${Math.random().toString(36).slice(2, 8)}`;

  /* ---------- sun patch ---------- */
  interface Shown {
    rel: number;
    el: number;
    k: number;
  }
  let goal = $derived.by((): Shown | null => {
    if (date === undefined || hour === undefined) return null;
    const sun = sunState(date, hour);
    return {
      rel: Math.max(-WINDOW_HALF_ANGLE, Math.min(WINDOW_HALF_ANGLE, sun.relative)),
      el: Math.max(MIN_ELEVATION, sun.elevation),
      k: Math.round(sun.intensity * 1000) / 1000
    };
  });
  let shown = $state<Shown>({ rel: 0, el: 20, k: 0 });
  let sunReady = false;
  let sunFrame = 0;
  // Ease between hours: the patch turns around the window and fades. A hidden
  // patch fades in or out where it stands instead of sweeping across the room.
  $effect(() => {
    const target = goal ?? { ...untrack(() => shown), k: 0 };
    const from = { ...untrack(() => shown) };
    cancelAnimationFrame(sunFrame);
    const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!sunReady || reduce || (from.k < 0.005 && target.k < 0.005)) {
      sunReady = true;
      shown = { ...target };
      return;
    }
    const to = { ...target };
    if (from.k < 0.005) {
      from.rel = to.rel;
      from.el = to.el;
    }
    if (to.k < 0.005) {
      to.rel = from.rel;
      to.el = from.el;
    }
    const start = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / 750);
      const e = 1 - (1 - p) ** 3;
      shown = {
        rel: from.rel + (to.rel - from.rel) * e,
        el: from.el + (to.el - from.el) * e,
        k: from.k + (to.k - from.k) * e
      };
      if (p < 1) sunFrame = requestAnimationFrame(step);
    };
    sunFrame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(sunFrame);
  });
  let sunOn = $derived(shown.k > 0.004);
  let patch = $derived(sunPatch(windowOpening, shown.rel, shown.el));
  let patchPoints = $derived(
    patch.points
      .map(([x, y]) => {
        const p = planPoint(x, y, mode);
        return `${r2(p.x)},${r2(p.y)}`;
      })
      .join(' ')
  );
  let ray = $derived.by(() => {
    const cx = (windowOpening.x0 + windowOpening.x1) / 2;
    const from = planPoint(cx, windowOpening.y, mode);
    const far = planPoint(
      (patch.points[2][0] + patch.points[3][0]) / 2,
      (patch.points[2][1] + patch.points[3][1]) / 2,
      mode
    );
    return { x1: r2(from.x), y1: r2(from.y), x2: r2(far.x), y2: r2(far.y) };
  });

  function r2(value: number): number {
    return Math.round(value * 100) / 100;
  }

  function inflate(rect: PlanRect, by: number): PlanRect {
    return { x: rect.x - by, y: rect.y - by, w: rect.w + 2 * by, h: rect.h + 2 * by };
  }

  function splitLines(rect: PlanRect, step: number): Array<[number, number, number, number]> {
    const out: Array<[number, number, number, number]> = [];
    if (rect.w >= rect.h) {
      for (let x = rect.x + step; x < rect.x + rect.w - 4; x += step) {
        out.push([x, rect.y, x, rect.y + rect.h]);
      }
    } else {
      for (let y = rect.y + step; y < rect.y + rect.h - 4; y += step) {
        out.push([rect.x, y, rect.x + rect.w, y]);
      }
    }
    return out;
  }

  /* ---------- text fitting (canvas measure, px) ---------- */
  let measureContext: CanvasRenderingContext2D | null = null;
  let sansFamily = '';
  function measure(text: string, weight: number, size: number): number {
    if (typeof document === 'undefined') return text.length * size * 0.56;
    if (!measureContext) {
      measureContext = document.createElement('canvas').getContext('2d');
      sansFamily =
        getComputedStyle(document.documentElement).getPropertyValue('--font-sans').trim() ||
        'sans-serif';
    }
    if (!measureContext) return text.length * size * 0.56;
    measureContext.font = `${weight} ${size}px ${sansFamily}`;
    return measureContext.measureText(text).width;
  }

  interface Fit {
    t: string;
    s: number;
    len?: number;
  }

  /** A line may be condensed by this factor (glyphs and spacing) before it is cut or wrapped (less on the phone: small text distorts sooner). */
  let squeeze = $derived(mode === 'wide' ? 1.15 : 1.06);

  /** One line: the largest size that fits; then up to 15% condensing; an ellipsis only as the very last resort. */
  function fitLine(text: string, weight: number, size: number, min: number, avail: number): Fit {
    for (let s = size; s >= min; s -= 0.5) {
      if (measure(text, weight, s) <= avail) return { t: text, s };
    }
    if (measure(text, weight, min) <= avail * squeeze) return { t: text, s: min, len: avail };
    for (let k = text.length - 1; k >= 3; k -= 1) {
      const short = `${text.slice(0, k)}…`;
      if (measure(short, weight, min) <= avail) return { t: short, s: min };
    }
    return { t: text.slice(0, 3), s: min };
  }

  /**
   * A name for a small tile: one line when it fits at the minimum size, else two lines
   * (at a space, or a single long word cut in the middle with a hyphen). Never below `min` px.
   */
  function fitName(text: string, weight: number, size: number, min: number, avail: number, minOne = min): Fit[] {
    // One line may go a little smaller than two lines do: a whole name on one line reads better than a split one.
    if (measure(text, weight, minOne) <= avail * squeeze) return [fitLine(text, weight, size, minOne, avail)];
    const cuts: Array<[string, string]> = [];
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length > 1) {
      for (let k = 1; k < words.length; k += 1) cuts.push([words.slice(0, k).join(' '), words.slice(k).join(' ')]);
    } else if (text.length >= 6) {
      for (let k = 3; k <= text.length - 3; k += 1) cuts.push([`${text.slice(0, k)}-`, text.slice(k)]);
    }
    let best: [string, string] | null = null;
    let bestWidth = Infinity;
    for (const [first, second] of cuts) {
      const width = Math.max(measure(first, weight, min), measure(second, weight, min));
      if (width < bestWidth) {
        best = [first, second];
        bestWidth = width;
      }
    }
    if (!best) return [fitLine(text, weight, size, min, avail)];
    // two lines are for a short tile: both at the minimum size, so the tile height holds
    const shared = min;
    return best.map((part) => fitLine(part, weight, shared, min, avail));
  }

  interface Seg extends Fit {
    cls: 'sn' | 'sl' | 'ss';
  }
  interface TextLine {
    x: number;
    y: number;
    segs: Seg[];
  }

  function tileText(seat: PlanSeat, rect: PlanRect): TextLine[] {
    const u = (px: number) => px / sc;
    const W = rect.w * sc;
    const H = rect.h * sc;
    const wide = mode === 'wide';
    const S = wide ? { num: 18, lab: 14, sub: 12 } : { num: 15, lab: 13, sub: 12 };
    // Names never go below 11 px: a longer name takes two lines (or is cut with a hyphen).
    const min = 11;
    const sub = Math.min(S.sub, W < 60 ? 11 : S.sub);
    // The phone tile has a 3 px person outline: keep the text clear of it.
    const avail = W - (wide ? 12 : 7);
    const lines: Seg[][] = [[{ t: String(seat.seat), cls: 'sn', s: S.num }]];
    if (seat.kind === 'free') {
      lines.push([{ t: 'Free', cls: 'sl', s: S.lab }]);
    } else if (seat.kind === 'away') {
      lines.push([{ t: 'Free', cls: 'sl', s: S.lab }]);
      lines.push([{ ...fitLine(seat.owner ?? '', 500, sub, min, avail), cls: 'ss' }]);
      lines.push([{ t: 'away', cls: 'ss', s: sub }]);
    } else {
      for (const part of fitName(seat.name ?? '', 650, S.lab, min, avail, wide ? min : 10.5)) lines.push([{ ...part, cls: 'sl' }]);
    }
    let factor = 1.16;
    const lineHeight = (line: Seg[]) => Math.max(...line.map((seg) => seg.s)) * factor;
    let total = lines.reduce((sum, line) => sum + lineHeight(line), 0) + 2;
    if (total > H - 8 && lines.length > 2 && seat.kind !== 'away') {
      // A two-line name on a short tile: the number shrinks to the name size and the lines sit closer.
      factor = wide ? 1.05 : 1;
      lines[0][0].s = Math.min(lines[0][0].s, 12);
      total = lines.reduce((sum, line) => sum + lineHeight(line), 0);
    }
    if (total > H - 8 && lines.length > 2 && seat.kind === 'away') {
      // Short tile: the number joins the first label line.
      const first = lines.splice(0, 2);
      let numSize = S.lab + 1;
      let labSize = S.lab;
      const width = () =>
        measure(first[0][0].t, 700, numSize) + measure(` ${first[1][0].t}`, 650, labSize);
      // The away bookmark sits top right, so this line gives up 8 px.
      while (width() > avail - 8 && labSize > min) {
        numSize -= 0.5;
        labSize -= 0.5;
      }
      lines.unshift([
        { ...first[0][0], s: numSize },
        { t: ' ', cls: 'sl', s: labSize },
        { ...first[1][0], s: labSize }
      ]);
      total = lines.reduce((sum, line) => sum + lineHeight(line), 0);
      if (total > H - 4 && lines.length > 2) {
        // Still too tall: owner and "away" share a line, else "away" goes
        // (the dashed border and hollow bookmark still say it).
        const joined = `${seat.owner ?? ''} away`;
        if (measure(joined, 500, sub) <= avail) lines.splice(1, 2, [{ t: joined, cls: 'ss', s: sub }]);
        else lines.splice(2, 1);
        total = lines.reduce((sum, line) => sum + lineHeight(line), 0);
      }
    }
    // The number's digits leave air above them: a tight three-line tile sits 1.5 px higher so the last line clears the outline.
    let y = rect.y + u((H - total) / 2 - (!wide && factor === 1 ? 1.5 : 0));
    const cx = rect.x + rect.w / 2;
    return lines.map((line, index) => {
      const h = lineHeight(line);
      const big = Math.max(...line.map((seg) => seg.s));
      const base = y + u(h * 0.5 + big * 0.36) + (index === 0 && lines.length > 1 ? 0 : u(2 * (index > 0 ? 1 : 0)));
      y += u(h);
      const shift = line.length > 1 && seat.kind === 'away' ? u(4) : 0;
      return { x: cx - shift, y: base, segs: line };
    });
  }

  const u = (px: number) => px / sc;
  const wide = $derived(mode === 'wide');

  function starPath(cx: number, cy: number, r: number): string {
    const points: string[] = [];
    for (let index = 0; index < 10; index += 1) {
      const angle = -Math.PI / 2 + (index * Math.PI) / 5;
      const radius = index % 2 === 0 ? r : r * 0.42;
      points.push(`${r2(cx + radius * Math.cos(angle))} ${r2(cy + radius * Math.sin(angle))}`);
    }
    return `M${points.join('L')}Z`;
  }

  function checkPath(cx: number, cy: number, r: number): string {
    return `M${r2(cx - r * 0.45)} ${r2(cy + r * 0.02)}L${r2(cx - r * 0.1)} ${r2(cy + r * 0.38)}L${r2(cx + r * 0.5)} ${r2(cy - r * 0.34)}`;
  }

  function markPath(kind: PlanKind, rect: PlanRect): string {
    const u = (px: number) => px / sc;
    const wide = mode === 'wide';
    const bw = u(wide ? 8 : 7);
    const bh = u(wide ? 11 : 10);
    const bx = rect.x + rect.w - u(wide ? 15 : 12);
    const by = rect.y + (kind === 'away' ? u(2) : 0);
    return `M${r2(bx)} ${r2(by)}H${r2(bx + bw)}V${r2(by + bh)}L${r2(bx + bw / 2)} ${r2(by + bh - u(3))}L${r2(bx)} ${r2(by + bh)}Z`;
  }

  let tiles = $derived(
    geometry.seats.map((rect) => {
      const seat = seats.find((entry) => entry.seat === rect.n) ?? {
        seat: rect.n,
        kind: 'free' as const,
        fixedSeat: false,
        isGuest: false
      };
      return { rect, seat, text: tileText(seat, rect) };
    })
  );

  function onKey(event: KeyboardEvent, seat: number): void {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(seat);
    }
  }
</script>

<svg
  class="plan"
  viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
  width={r2(vb.w * sc)}
  height={r2(vb.h * sc)}
  role="group"
  aria-label={label}
>
  <defs>
    <filter id={`${uid}-sh`} x="-20%" y="-20%" width="140%" height="160%">
      <feDropShadow class="m-sh" dx="0" dy={r2(2 / sc)} stdDeviation={r2(3 / sc)} />
    </filter>
    <pattern
      id={`${uid}-pl`}
      patternUnits="userSpaceOnUse"
      x={geometry.plank.x}
      y={geometry.plank.y}
      width={geometry.plank.w}
      height={geometry.plank.h}
    >
      <path class="m-plank" d={geometry.plank.path} stroke-width="1" vector-effect={NS} />
    </pattern>
    <clipPath id={`${uid}-fc`}><polygon points={geometry.floor} /></clipPath>
    <filter id={`${uid}-bl`} filterUnits="userSpaceOnUse" x={vb.x} y={vb.y} width={vb.w} height={vb.h}>
      <feGaussianBlur stdDeviation="3.5" />
    </filter>
    <linearGradient id={`${uid}-sg`} gradientUnits="userSpaceOnUse" x1={ray.x1} y1={ray.y1} x2={ray.x2} y2={ray.y2}>
      <stop class="m-s" offset="0" stop-opacity="1" />
      <stop class="m-s" offset="0.7" stop-opacity="0.9" />
      <stop class="m-s" offset="1" stop-opacity="0.35" />
    </linearGradient>
    <mask id={`${uid}-sm`} maskUnits="userSpaceOnUse" x={vb.x} y={vb.y} width={vb.w} height={vb.h}>
      <polygon points={patchPoints} fill="#fff" filter={`url(#${uid}-bl)`} />
    </mask>
  </defs>

  <g aria-hidden="true">
    <polygon class="m-floor" points={geometry.floor} />
    <polygon points={geometry.floor} fill={`url(#${uid}-pl)`} />
    <rect class="m-recess" x={geometry.recess.x} y={geometry.recess.y} width={geometry.recess.w} height={geometry.recess.h} />
    {#if daylight}
      <polygon class="m-tint" points={geometry.floor} style:fill={daylight.tint} style:opacity={daylight.tintOpacity} />
    {/if}
    <path class="m-wall" d={geometry.wall} fill-rule="evenodd" />
    <rect class="m-red" x={geometry.leftWall.x} y={geometry.leftWall.y} width={geometry.leftWall.w} height={geometry.leftWall.h} />
    <rect class="m-glass" x={geometry.window.x} y={geometry.window.y} width={geometry.window.w} height={geometry.window.h} stroke-width="1" vector-effect={NS} />
    {#each splitLines(geometry.window, 59) as [x1, y1, x2, y2]}
      <line class="m-gl" {x1} {y1} {x2} {y2} stroke-width="1" vector-effect={NS} />
    {/each}
    <rect class="m-glass" x={geometry.door.x} y={geometry.door.y} width={geometry.door.w} height={geometry.door.h} stroke-width="1" vector-effect={NS} />
    {#each geometry.cupboards as cup}
      <rect class="m-cup" x={cup.x} y={cup.y} width={cup.w} height={cup.h} stroke-width="1" vector-effect={NS} />
      {#each splitLines(cup, 60) as [x1, y1, x2, y2]}
        <line class="m-cl" {x1} {y1} {x2} {y2} stroke-width="1" vector-effect={NS} />
      {/each}
    {/each}
    {#each geometry.objects as obj}
      <rect class="m-obj" x={obj.x} y={obj.y} width={obj.w} height={obj.h} rx={r2(3 / sc)} />
    {/each}
    {#each geometry.desks as desk}
      <rect class="m-desk" x={desk.x} y={desk.y} width={desk.w} height={desk.h} rx={r2(4 / sc)} stroke-width="1" vector-effect={NS} filter={`url(#${uid}-sh)`} />
    {/each}
    {#if sunOn}
      <g clip-path={`url(#${uid}-fc)`} class="m-sun" style:opacity={`calc(var(--sun-o) * ${r2(shown.k)})`}>
        <polygon points={patchPoints} fill={`url(#${uid}-sg)`} filter={`url(#${uid}-bl)`} />
      </g>
    {/if}
  </g>

  {#each tiles as { rect, seat, text } (rect.n)}
    {@const isSelected = selected === rect.n}
    {@const isUsual = usualSeat === rect.n && (seat.kind === 'free' || seat.kind === 'away')}
    {@const name = seatLabel(seat) + (isUsual ? ', suggested for you' : '')}
    {@const person = seat.name && !seat.isGuest && seat.kind !== 'free' && seat.kind !== 'away' ? seat.name : null}
    {@const pcol = person !== null && (seat.kind === 'taken' || seat.kind === 'fixed') ? personColor(person, colors) : undefined}
    {@const dim = focusName !== null && person !== focusName}
    {@const focused = focusName !== null && person === focusName}
    {@const focusRing = inflate(rect, 8 / sc)}
    {@const ring = inflate(rect, 4.5 / sc)}
    {@const hit = inflate(rect, 3 / sc)}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <g
      class="ptile k-{seat.kind}"
      class:sel={isSelected}
      class:has-pc={pcol !== undefined}
      style:--pcol={pcol}
      class:dim
      class:focused
      class:live={live && person !== null}
      data-seat={rect.n}
      tabindex="0"
      role="button"
      aria-pressed={isSelected}
      aria-label={name}
      onclick={() => onSelect(rect.n)}
      onkeydown={(event) => onKey(event, rect.n)}
    >
      <title>{name}</title>
      <rect class="hit" x={hit.x} y={hit.y} width={hit.w} height={hit.h} />
      <rect class="fr" x={focusRing.x} y={focusRing.y} width={focusRing.w} height={focusRing.h} rx={r2(14 / sc)} vector-effect={NS} />
      {#if isSelected}
        <rect class="ring" x={ring.x} y={ring.y} width={ring.w} height={ring.h} rx={r2(12 / sc)} vector-effect={NS} />
      {/if}
      <rect
        class="tile"
        x={rect.x}
        y={rect.y}
        width={rect.w}
        height={rect.h}
        rx={r2(9 / sc)}
        vector-effect={NS}
        filter={seat.kind === 'mine' || isSelected ? `url(#${uid}-sh)` : undefined}
      />
      {#if sunOn}
        <rect
          class="tsun"
          x={rect.x}
          y={rect.y}
          width={rect.w}
          height={rect.h}
          rx={r2(9 / sc)}
          mask={`url(#${uid}-sm)`}
          style:opacity={`calc(var(--sun-tile-o) * ${r2(shown.k)})`}
        />
      {/if}
      {#if seat.fixedSeat && (seat.kind === 'fixed' || seat.kind === 'away' || seat.kind === 'mine')}
        <path
          class={seat.kind === 'away' ? 'mark-h' : 'mark'}
          d={markPath(seat.kind, rect)}
          vector-effect={seat.kind === 'away' ? NS : undefined}
        />
      {/if}
      {#if person !== null}
        {#if live}
          <rect class="pulse" x={rect.x} y={rect.y} width={rect.w} height={rect.h} rx={r2(9 / sc)} vector-effect={NS} />
        {/if}
      {:else if isUsual}
        <path class="star" d={starPath(rect.x + u(10), rect.y + u(10), u(wide ? 7 : 6))} />
      {/if}
      {#if celebrate === rect.n}
        <rect class="burst" x={rect.x} y={rect.y} width={rect.w} height={rect.h} rx={r2(9 / sc)} vector-effect={NS} />
        <g class="done">
          <circle cx={r2(rect.x + rect.w - u(13))} cy={r2(rect.y + u(13))} r={r2(u(10))} />
          <path d={checkPath(rect.x + rect.w - u(13), rect.y + u(13), u(10))} vector-effect={NS} />
        </g>
      {/if}
      {#each text as line}
        {#if line.segs.length === 1}
          {@const seg = line.segs[0]}
          <text
            class={seg.cls}
            x={r2(line.x)}
            y={r2(line.y)}
            text-anchor="middle"
            font-size={r2(seg.s / sc)}
            textLength={seg.len ? r2(seg.len / sc) : undefined}
            lengthAdjust={seg.len ? 'spacingAndGlyphs' : undefined}>{seg.t}</text
          >
        {:else}
          <text x={r2(line.x)} y={r2(line.y)} text-anchor="middle"
            >{#each line.segs as seg}<tspan class={seg.cls} font-size={r2(seg.s / sc)}>{seg.t}</tspan>{/each}</text
          >
        {/if}
      {/each}
    </g>
  {/each}
</svg>

<style>
  .plan {
    --sun: #FFD684;
    --sun-o: 0.52;
    --sun-tile-o: 0.24;
    display: block;
    overflow: visible;
    font-family: var(--font-sans);
    -webkit-tap-highlight-color: transparent;
  }
  .m-floor { fill: var(--m-floor); }
  .m-plank { stroke: var(--m-plank); }
  .m-recess { fill: var(--m-recess); }
  .m-wall { fill: var(--m-wall); }
  .m-red { fill: var(--m-red); }
  .m-glass { fill: var(--m-glass); stroke: var(--m-glass-line); }
  .m-gl { stroke: var(--m-glass-line); }
  .m-cup { fill: var(--m-cup); stroke: var(--m-cup-line); }
  .m-cl { stroke: var(--m-cup-line); }
  .m-obj { fill: var(--m-obj); }
  .m-desk { fill: var(--m-desk); stroke: var(--m-desk-line); }
  .m-s { stop-color: var(--sun); }
  .m-sh { flood-color: var(--m-shadow); flood-opacity: var(--m-shadow-o); }

  .ptile { cursor: pointer; outline: none; }
  .ptile .hit { fill: transparent; stroke: none; }
  .ptile .fr { fill: none; stroke: transparent; stroke-width: 3px; pointer-events: none; }
  .ptile:focus-visible .fr { stroke: var(--focus); }
  .ptile .ring { fill: none; stroke: var(--s-ring); stroke-width: 2.5px; }
  .ptile .tile { stroke-width: 1.25px; }
  .ptile:hover .tile { stroke-width: 2.25px; }
  /* Free is the quiet state: a faint wash and a thin dashed line, no solid fill.
     Taken, fixed and yours stay solid. A fixed seat released by its owner is
     free too, but a little louder: longer dashes, firmer fill, owner text. */
  .k-free .tile { fill: var(--p-free-fill); stroke: var(--p-free-line); stroke-width: 1.25px; stroke-dasharray: 3 3.5; }
  .k-free:hover .tile { fill: var(--p-free-fill-hover); stroke-width: 1.75px; }
  .k-away .tile { fill: var(--p-away-fill); stroke: var(--p-away-line); stroke-width: 1.75px; stroke-dasharray: 7 3.5; }
  .k-away:hover .tile { stroke-width: 2.5px; }
  .k-taken .tile,
  .k-fixed .tile { fill: var(--s-taken); stroke: var(--s-taken-line); }
  /* One colour per person: the outline of their taken tile. */
  .ptile.has-pc .tile { stroke: var(--pcol); stroke-width: 3px; }
  .ptile.has-pc:hover .tile { stroke-width: 3.75px; }
  .ptile.has-pc.focused .tile { stroke-width: 4.5px; }
  .k-mine .tile { fill: var(--s-mine); stroke: var(--s-mine); }
  .sn { font-family: var(--font-serif); font-weight: 700; }
  .sl { font-weight: 650; }
  .ss { font-weight: 500; }
  .k-free .sn { fill: var(--p-free-num); }
  .k-free .sl { fill: var(--p-free-ink); font-weight: 500; }
  .k-away .sn { fill: var(--s-free-num); }
  .k-away .sl { fill: var(--s-free-ink); }
  .k-away .ss { fill: var(--s-sub); }
  .k-taken text,
  .k-fixed text { fill: var(--s-taken-ink); }
  .k-mine text { fill: var(--s-mine-ink); }
  .mark { fill: var(--s-mark); }
  .k-mine .mark { fill: var(--s-mine-ink); }
  .mark-h { fill: none; stroke: var(--s-mark-hollow); stroke-width: 1.5px; }

  :global(:root[data-theme='dark']) .plan {
    --sun: #FFD9A0;
    --sun-o: 0.2;
    --sun-tile-o: 0.14;
  }
  .m-sun, .tsun { pointer-events: none; }
  .tsun { fill: var(--sun); }
  .k-mine .tsun { --sun-tile-o: 0.12; }
  .m-tint { transition: opacity 0.6s ease, fill 0.6s ease; pointer-events: none; }
  .ptile .tile { transition: fill var(--dur-color) var(--ease-standard), stroke var(--dur-color) var(--ease-standard), stroke-width var(--dur-press) var(--ease-standard); }
  .ptile { transition: opacity var(--dur-tabs) var(--ease-standard); }
  .ptile.dim { opacity: 0.36; }
  .ptile.focused .tile { stroke-width: 3px; }
  .pulse { fill: none; stroke: var(--pcol, var(--s-taken-line)); stroke-width: 2px; opacity: 0; pointer-events: none; transform-box: fill-box; transform-origin: center; }
  .live .pulse { animation: pulse 2.8s ease-out infinite; }
  .star { fill: var(--s-free-ink); stroke: var(--s-free); stroke-width: 1px; vector-effect: non-scaling-stroke; pointer-events: none; }
  .burst { fill: none; stroke: var(--s-mine); stroke-width: 3px; pointer-events: none; transform-box: fill-box; transform-origin: center; animation: burst 0.9s ease-out forwards; }
  .done { pointer-events: none; animation: done-pop 0.35s cubic-bezier(0.2, 0.9, 0.3, 1.4) both; transform-box: fill-box; transform-origin: center; }
  .done circle { fill: var(--success); stroke: var(--s-free); stroke-width: 1.5px; vector-effect: non-scaling-stroke; }
  .done path { fill: none; stroke: #fff; stroke-width: 2px; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: 20; stroke-dashoffset: 20; animation: check 0.35s 0.15s ease-out forwards; }
  @keyframes pulse { 0% { opacity: 0.5; transform: scale(1); } 70%, 100% { opacity: 0; transform: scale(1.1); } }
  @keyframes burst { 0% { opacity: 0.9; transform: scale(1); } 100% { opacity: 0; transform: scale(1.22); } }
  @keyframes done-pop { 0% { opacity: 0; transform: scale(0.4); } 100% { opacity: 1; transform: scale(1); } }
  @keyframes check { to { stroke-dashoffset: 0; } }
  @media (prefers-reduced-motion: reduce) {
    .m-tint, .ptile, .ptile .tile { transition: none; }
    .live .pulse { animation: none; opacity: 0; }
    .burst { animation: none; opacity: 0; }
    .done, .done path { animation: none; stroke-dashoffset: 0; }
  }
</style>
