<script lang="ts">
  import { mapLayouts, type MapMode, type MapSeat } from '../lib/map-layout';
  import type { SeatViewData } from '../lib/seat-view';
  import {
    seatAccessibleLabel,
    seatFreeRange,
    seatMapLabel
  } from '../lib/seat-view';

  let {
    seatViews,
    past = false,
    selected = null,
    onSelect
  }: {
    seatViews: SeatViewData[];
    past?: boolean;
    selected?: number | null;
    onSelect: (seat: number) => void;
  } = $props();

  function viewFor(number: number): SeatViewData {
    return (
      seatViews.find((view) => view.number === number) ?? {
        number,
        state: 'free'
      }
    );
  }

  function truncate(label: string, max: number): string {
    return label.length > max ? `${label.slice(0, max - 1)}…` : label;
  }

  function handleKey(event: KeyboardEvent, seat: number): void {
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
      event.preventDefault();
      onSelect(seat);
    }
  }
</script>

{#snippet seatTile(seat: MapSeat, mode: MapMode)}
  {@const view = viewFor(seat.number)}
  {@const partial = view.state === 'partial'}
  {@const partialRange = partial ? seatFreeRange(view) : null}
  {@const label = partial ? '' : seatMapLabel(view)}
  {@const shortLabel = truncate(label, 6)}
  {@const fullLabel = truncate(label, 9)}
  {@const accessible = seatAccessibleLabel(view, past)}
  <g
    class="seat seat-{view.state}"
    class:selected={selected === seat.number}
    class:seat-past={past}
    role="button"
    tabindex="0"
    aria-label={accessible}
    onclick={() => onSelect(seat.number)}
    onkeydown={(event) => handleKey(event, seat.number)}
  >
    <title>{accessible}</title>
    <rect
      class="seat-ring"
      x={seat.rect.x - 5}
      y={seat.rect.y - 5}
      width={seat.rect.width + 10}
      height={seat.rect.height + 10}
    />
    <rect
      class="seat-fill"
      x={seat.rect.x}
      y={seat.rect.y}
      width={seat.rect.width}
      height={seat.rect.height}
    />
    {#if view.state === 'taken'}
      <rect
        class="seat-hatch"
        x={seat.rect.x}
        y={seat.rect.y}
        width={seat.rect.width}
        height={seat.rect.height}
        fill={`url(#seat-hatch-${mode})`}
      />
    {/if}
    {#if view.state === 'free'}
      <circle
        class="seat-status-dot seat-free-dot"
        cx={seat.dot.cx}
        cy={seat.dot.cy}
        r="5.5"
      />
    {/if}
    {#if view.state === 'partial'}
      <g
        class="seat-status-dot seat-split-dot"
        transform={`translate(${seat.dot.cx} ${seat.dot.cy})`}
      >
        <g class="seat-split-dot-shape">
          <circle r="5.5" fill="var(--line-strong)" />
          <path
            d="M0 -5.5 A5.5 5.5 0 0 0 0 5.5 Z"
            fill="var(--success)"
          />
        </g>
      </g>
    {/if}
    {#if view.state === 'fixed' || view.state === 'mine-fixed'}
      <g
        class="seat-mark"
        transform={`translate(${seat.mark.x} ${seat.mark.y})`}
      >
        <circle cx="8" cy="4" r="2.5" />
        <path d="M3.2 14c.4-3.2 2.4-4.8 4.8-4.8s4.4 1.6 4.8 4.8" />
      </g>
    {/if}
    <text
      class="seat-number"
      x={seat.numberPos.x}
      y={seat.numberPos.y}>{seat.number}</text
    >
    {#if partial && partialRange}
      <text
        class="seat-name seat-partial-two"
        x={seat.partialFree.x}
        y={seat.partialFree.y}>Free</text
      >
      <text
        class="seat-name seat-partial-two"
        x={seat.partialRange.x}
        y={seat.partialRange.y}>{partialRange}</text
      >
      <text
        class="seat-name seat-partial-one"
        x={seat.partialOne.x}
        y={seat.partialOne.y}>Free {partialRange}</text
      >
    {:else}
      <text
        class="seat-name seat-name-short"
        x={seat.namePos.x}
        y={seat.namePos.y}
        clip-path={`url(#seat-label-${mode}-${seat.number})`}>{shortLabel}</text
      >
      <text
        class="seat-name seat-name-full"
        x={seat.namePos.x}
        y={seat.namePos.y}
        clip-path={`url(#seat-label-${mode}-${seat.number})`}>{fullLabel}</text
      >
    {/if}
  </g>
{/snippet}

{#snippet roomMap(mode: MapMode)}
  {@const map = mapLayouts[mode]}
  <svg
    class={`room-map room-map-${mode}`}
    viewBox={map.viewBox}
    role="group"
    aria-label="Room 310 seat map"
  >
    <defs>
      <pattern
        id={`seat-hatch-${mode}`}
        width={mode === 'phone' ? '14.7' : '8.2'}
        height={mode === 'phone' ? '14.7' : '8.2'}
        patternUnits="userSpaceOnUse"
        patternTransform="rotate(45)"
      >
        <line
          x1="0"
          y1="0"
          x2="0"
          y2={mode === 'phone' ? '14.7' : '8.2'}
          stroke="var(--seat-taken-border)"
          stroke-width="1.5"
          stroke-opacity="0.55"
          vector-effect="non-scaling-stroke"
        />
      </pattern>
      {#each map.seats as seat (seat.number)}
        <clipPath id={`seat-label-${mode}-${seat.number}`}>
          <rect
            x={seat.clip.x}
            y={seat.clip.y}
            width={seat.clip.width}
            height={seat.clip.height}
          />
        </clipPath>
      {/each}
    </defs>

    <path class="map-floor" d={map.floorPath} />

    <rect
      class="map-window"
      x={map.window.x}
      y={map.window.y}
      width={map.window.width}
      height={map.window.height}
      rx="2"
    />
    <text
      class="map-caption"
      x={map.windowLabel.x}
      y={map.windowLabel.y}
      text-anchor={map.windowLabel.anchor}
      dominant-baseline={map.windowLabel.baseline}>{map.windowLabel.text}</text
    >

    <g aria-hidden="true">
      {#each map.cupboards as cupboard}
        <rect
          class="map-cupboard"
          x={cupboard.x}
          y={cupboard.y}
          width={cupboard.width}
          height={cupboard.height}
        />
      {/each}
    </g>

    <rect
      class="map-door"
      x={map.doorLeaf.x}
      y={map.doorLeaf.y}
      width={map.doorLeaf.width}
      height={map.doorLeaf.height}
      rx="2"
    />
    <text
      class="map-caption"
      x={map.doorLabel.x}
      y={map.doorLabel.y}
      text-anchor={map.doorLabel.anchor}
      dominant-baseline={map.doorLabel.baseline}>{map.doorLabel.text}</text
    >

    {#each map.desks as desk (desk.id)}
      <g class="map-desk">
        <rect
          x={desk.rect.x}
          y={desk.rect.y}
          width={desk.rect.width}
          height={desk.rect.height}
          rx="11"
        />
        <text
          x={desk.labelPos.x}
          y={desk.labelPos.y}
          text-anchor="middle"
          dominant-baseline="central">{desk.label}</text
        >
      </g>
    {/each}

    {#each map.objects as object (object.id)}
      <g class="map-object-group" role="img" aria-label={object.ariaLabel}>
        <title>{object.ariaLabel}</title>
        {#if object.kind === 'tree' && object.tree}
          <rect
            class="map-trunk"
            x={object.tree.trunk.x}
            y={object.tree.trunk.y}
            width={object.tree.trunk.width}
            height={object.tree.trunk.height}
          />
          <polygon class="map-tree" points={object.tree.polygon} />
        {:else if object.kind === 'fpga' && object.rect}
          <rect
            class="map-fpga"
            x={object.rect.x}
            y={object.rect.y}
            width={object.rect.width}
            height={object.rect.height}
            rx="3"
          />
          {#if object.fpgaInner}
            <rect
              class="map-fpga-inner"
              x={object.fpgaInner.x}
              y={object.fpgaInner.y}
              width={object.fpgaInner.width}
              height={object.fpgaInner.height}
              rx="1.5"
            />
          {/if}
          {#each object.labels as label}
            <text
              class="object-label"
              x={label.x}
              y={label.y}
              text-anchor={label.anchor}
              dominant-baseline={label.baseline}>{label.text}</text
            >
          {/each}
        {:else if object.rect}
          <rect
            class="map-object"
            x={object.rect.x}
            y={object.rect.y}
            width={object.rect.width}
            height={object.rect.height}
            rx="4"
          />
          {#each object.drawerLines ?? [] as line}
            <line
              class="drawer-line"
              x1={line.x1}
              y1={line.y1}
              x2={line.x2}
              y2={line.y2}
            />
          {/each}
          {#each object.labels as label}
            <text
              class="object-label"
              x={label.x}
              y={label.y}
              text-anchor={label.anchor}
              dominant-baseline={label.baseline}>{label.text}</text
            >
          {/each}
        {/if}
      </g>
    {/each}

    {#each map.seats as seat (seat.number)}
      {@render seatTile(seat, mode)}
    {/each}
  </svg>
{/snippet}

<ul class="map-legend" aria-label="Seat states">
  <li class="legend-item">
    <span class="legend-swatch legend-free" aria-hidden="true"></span>Free
  </li>
  <li class="legend-item">
    <span class="legend-swatch legend-partfree" aria-hidden="true"></span
    >Part-free
  </li>
  <li class="legend-item">
    <span class="legend-swatch legend-mine" aria-hidden="true"></span>Yours
  </li>
  <li class="legend-item">
    <span class="legend-swatch legend-booked" aria-hidden="true"></span>Booked
  </li>
  <li class="legend-item">
    <span class="legend-swatch legend-fixed" aria-hidden="true">
      <svg class="legend-mark" viewBox="0 0 12 12" aria-hidden="true">
        <circle cx="6" cy="4" r="1.6" />
        <path d="M3.3 10c.3-2.2 1.5-3.3 2.7-3.3s2.4 1.1 2.7 3.3" />
      </svg>
    </span>Fixed
  </li>
  <li class="legend-item">
    <span class="legend-swatch legend-released" aria-hidden="true"></span
    >Released
  </li>
</ul>

<div class="room-map-frame">
  <div class="map-floor-bg" aria-hidden="true"></div>
  {@render roomMap('wide')}
  {@render roomMap('phone')}
</div>
