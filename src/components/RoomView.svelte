<script lang="ts">
  import { untrack } from 'svelte';
  import type { WeekData } from '../lib/api';
  import { occupantsAt } from '../lib/occupancy';
  import WhiteboardOverlay from './WhiteboardOverlay.svelte'; // WHITEBOARD (1/5)
  import { noteWeekLooks, roomLooksOptions } from '../lib/characters/room-looks'; // CUSTOM-E4 (9/22)
  import { scheduleBake } from '../lib/tvbake/schedule'; // office screen sprites: drawn later, when idle
  import type { RoomHandle } from '../lib/room3d/index';
  import { PHONE_STAGE_BAND_PX, type ViewIndex } from '../lib/room3d/camera';
  import {
    clampZoom,
    initialViewState,
    movedPastTapLimit,
    tapAllowed,
    type Point
  } from '../lib/room3d/view-state';
  import {
    seatAccessibleLabel,
    type SeatViewData
  } from '../lib/seat-view';

  let {
    week,
    date,
    hour,
    seatStates,
    selectedSeat,
    past = false,
    phone = false,
    onSelectSeat,
    onEmptyTap,
    onReady,
    onUnavailable
  }: {
    week: WeekData;
    date: string;
    hour: number;
    seatStates: SeatViewData[];
    selectedSeat: number | null;
    past?: boolean;
    /** Phone stage: fills its parent edge to edge, thumb controls in a bottom band. */
    phone?: boolean;
    onSelectSeat: (seat: number) => void;
    /** A tap on nothing (not a seat, a person or the board). */
    onEmptyTap?: () => void;
    /** The scene is drawn and the room is interactive. */
    onReady?: () => void;
    onUnavailable: () => void;
  } = $props();

  const initial = initialViewState(
    typeof window === 'undefined' ? 1280 : window.innerWidth
  );

  let canvas = $state<HTMLCanvasElement | undefined>(undefined);
  let roomElement: HTMLDivElement;
  let room = $state<RoomHandle | null>(null);
  let ready = $state(false);
  let hover = $state<{ seat: number; x: number; y: number } | null>(null);
  let lastTurnAt: number | null = null;
  let zoom = initial.zoom;
  let view = $state<ViewIndex>(initial.view);
  let mountSeq = 0;
  let boardOpen = $state(false); // WHITEBOARD (2/5)

  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let occupants = $derived(occupantsAt(week, date, hour));

  interface Press {
    id: number;
    start: Point;
  }

  const pointers = new Map<number, Point>();
  let press: Press | null = null;
  let dragged = false;
  let pinching = false;
  let pinch: { distance: number; zoom: number } | null = null;
  let lastPoint: Point | null = null;

  function seatView(number: number): SeatViewData {
    return (
      seatStates.find((view) => view.number === number) ?? {
        number,
        state: 'free'
      }
    );
  }

  function distance(a: Point, b: Point): number {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function firstTwoPointers(): [Point, Point] | null {
    if (pointers.size < 2) return null;
    const values = [...pointers.values()];
    return [values[0], values[1]];
  }

  function localPoint(event: PointerEvent): Point {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function updateHover(event: PointerEvent): void {
    if (event.pointerType !== 'mouse' || press || pinching) {
      hover = null;
      return;
    }
    if (!room) return;
    const seat = room.pick(event.clientX, event.clientY);
    const point = localPoint(event);
    if (seat === null) {
      room.setHover(null, room.pickWhiteboard(event.clientX, event.clientY)); // WHITEBOARD (3/5)
      hover = null;
      return;
    }
    room.setHover(seat);
    const maxX = Math.max(110, canvas.clientWidth - 110);
    hover = {
      seat,
      x: Math.min(Math.max(point.x, 110), maxX),
      y: Math.max(point.y, 40)
    };
  }

  function onPointerDown(event: PointerEvent): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    roomElement?.focus({ preventScroll: true });
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Safari can throw when the pointer is already gone; gestures still work.
    }

    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointers.size === 1) {
      press = { id: event.pointerId, start: { x: event.clientX, y: event.clientY } };
      lastPoint = { x: event.clientX, y: event.clientY };
      dragged = false;
      pinching = false;
      pinch = null;
      hover = null;
      room?.setHover(null);
    } else if (pointers.size === 2) {
      const pair = firstTwoPointers();
      if (pair) {
        pinching = true;
        press = null;
        dragged = false;
        pinch = { distance: distance(pair[0], pair[1]), zoom };
        hover = null;
        room?.setHover(null);
      }
    }
  }

  function onPointerMove(event: PointerEvent): void {
    if (!pointers.has(event.pointerId)) {
      updateHover(event);
      return;
    }

    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pinching) {
      const pair = firstTwoPointers();
      if (pair && pinch && pinch.distance > 0) {
        const next = clampZoom(
          pinch.zoom * (distance(pair[0], pair[1]) / pinch.distance)
        );
        zoom = next;
        room?.setZoom(next);
      }
      event.preventDefault();
      return;
    }

    if (press && press.id === event.pointerId) {
      const point = { x: event.clientX, y: event.clientY };
      if (!dragged && movedPastTapLimit(press.start, point)) {
        dragged = true;
        hover = null;
        room?.setHover(null);
      }
      if (dragged) {
        if (lastPoint) {
          room?.pan(point.x - lastPoint.x, point.y - lastPoint.y);
        }
        lastPoint = point;
      }
      event.preventDefault();
      return;
    }

    updateHover(event);
  }

  function endPinchIfNeeded(): void {
    if (pinching && pointers.size < 2) {
      pinching = false;
      pinch = null;
      press = null;
      dragged = true;
    }
  }

  function onPointerUp(event: PointerEvent): void {
    pointers.delete(event.pointerId);

    if (pinching) {
      endPinchIfNeeded();
      return;
    }

    const current = press;
    press = null;
    lastPoint = null;
    if (!current || current.id !== event.pointerId || dragged) {
      return;
    }
    if (!tapAllowed(performance.now(), lastTurnAt)) {
      return;
    }
    if (room) {
      const seat = room.tap(event.clientX, event.clientY);
      if (seat === null && !room.pickWhiteboard(event.clientX, event.clientY)) onEmptyTap?.();
    }
    hover = null;
    room?.setHover(null);
  }

  function onPointerCancel(event: PointerEvent): void {
    pointers.delete(event.pointerId);
    if (press?.id === event.pointerId) {
      press = null;
      dragged = true;
    }
    endPinchIfNeeded();
    hover = null;
    room?.setHover(null);
  }

  function onPointerLeave(event: PointerEvent): void {
    if (event.pointerType !== 'mouse' || press) return;
    hover = null;
    room?.setHover(null);
  }

  function onWheel(event: WheelEvent): void {
    event.preventDefault();
    const next = clampZoom(zoom * Math.exp(-event.deltaY * 0.0015));
    zoom = next;
    room?.setZoom(next);
    hover = null;
    room?.setHover(null);
  }

  function turn(direction: -1 | 1): void {
    if (!room) return;
    lastTurnAt = performance.now();
    hover = null;
    room.setHover(null);
    view = room.turn(direction);
  }

  function goToView(next: ViewIndex): void {
    if (!room || next === view) return;
    lastTurnAt = performance.now();
    hover = null;
    room.setHover(null);
    room.setView(next, true);
    view = next;
  }

  const VIEWS: readonly ViewIndex[] = [0, 1, 2, 3];

  function onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    const key = event.key.toLowerCase();
    if (key === 'q') {
      event.preventDefault();
      turn(-1);
    } else if (key === 'e') {
      event.preventDefault();
      turn(1);
    }
  }

  $effect(() => {
    if (!room) return;
    room.setSeatStates(
      new Map(seatStates.map((seat) => [seat.number, seat.state]))
    );
    room.setSelected(selectedSeat);
    room.setDate(date);
    room.setHour(hour);
    void room.setOccupants(occupants);
  });

  // CUSTOM-E4 (12/22): the week payload carries looksRev; when it moves the looks store refetches.
  $effect(() => noteWeekLooks(week));

  // One mount per canvas.
  $effect(() => {
    const element = canvas;
    if (!element) return;

    let cancelled = false;
    const seq = ++mountSeq;
    const startView = untrack(() => view);
    const startZoom = untrack(() => zoom);

    void (async () => {
      try {
        const { mountRoom } = await import('../lib/room3d/index');
        const roomLooks = await roomLooksOptions(); // CUSTOM-E4 (10/22): saved looks (T20: always)
        const mounted = await mountRoom(element, {
          reducedMotion,
          view: startView,
          zoom: startZoom,
          phoneBandPx: phone ? PHONE_STAGE_BAND_PX : 0,
          hints: true,
          ...roomLooks // CUSTOM-E4 (11/22)
        });
        if (cancelled || seq !== mountSeq) {
          mounted.dispose();
          return;
        }
        mounted.onSeatTap((seat) => onSelectSeat(seat));
        mounted.onWhiteboardClick(() => (boardOpen = true)); // WHITEBOARD (4/5)
        room = mounted;
        ready = true;
        onReady?.();
        scheduleBake();
      } catch (error) {
        console.error('3D room failed to load', error);
        if (!cancelled && seq === mountSeq) onUnavailable();
      }
    })();

    return () => {
      cancelled = true;
      room?.dispose();
      room = null;
      ready = false;
    };
  });
</script>

<!-- The wrapper is the focus target for Q/E. The canvas is aria-hidden and the
     offscreen seat buttons below are the actual accessible controls. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="room-view"
  class:is-phone={phone}
  bind:this={roomElement}
  role="group"
  aria-label={`Room 310 3D room, view ${view + 1} of 4`}
  tabindex="0"
  onkeydown={onKeydown}
>
  <ul class="visually-hidden room-seat-list" aria-label="Seats">
    {#each seatStates as seat (seat.number)}
      <li>
        <button
          type="button"
          onfocus={() => room?.setHover(seat.number)}
          onblur={() => room?.setHover(null)}
          onclick={() => onSelectSeat(seat.number)}
        >
          {seatAccessibleLabel(seat, past)}
        </button>
      </li>
    {/each}
  </ul>

  <div class="room-stage">
    <canvas
      class="room-canvas"
      bind:this={canvas}
      aria-hidden="true"
      onpointerdown={onPointerDown}
      onpointermove={onPointerMove}
      onpointerup={onPointerUp}
      onpointercancel={onPointerCancel}
      onpointerleave={onPointerLeave}
      onwheel={onWheel}
      oncontextmenu={(event) => event.preventDefault()}
    ></canvas>

    {#if !ready}
      <p class="room-loading" role="status">Loading the room…</p>
    {/if}

    <WhiteboardOverlay {room} bind:open={boardOpen} /> <!-- WHITEBOARD (5/5) -->

    {#if hover}
      <p
        class="room-hover-tag"
        style:left={`${hover.x}px`}
        style:top={`${hover.y}px`}
      >
        {seatAccessibleLabel(seatView(hover.seat), past)}
      </p>
    {/if}

    <div class="room-turn-controls" class:phone>
      <button
        class="room-turn"
        type="button"
        aria-label="Turn left"
        title="Turn left (Q)"
        disabled={!ready}
        onclick={() => turn(-1)}
      >
        <svg
          viewBox="0 0 24 24"
          width="20"
          height="20"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          stroke-width="1.9"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="m14 6-6 6 6 6" />
        </svg>
      </button>
      {#if phone}
        <div class="room-views" role="group" aria-label="View">
          {#each VIEWS as k}
            <button
              class="room-view-dot"
              type="button"
              aria-label={`View ${k + 1} of 4`}
              aria-pressed={view === k}
              disabled={!ready}
              onclick={() => goToView(k)}
            ><span aria-hidden="true"></span></button>
          {/each}
        </div>
      {/if}
      <button
        class="room-turn"
        type="button"
        aria-label="Turn right"
        title="Turn right (E)"
        disabled={!ready}
        onclick={() => turn(1)}
      >
        <svg
          viewBox="0 0 24 24"
          width="20"
          height="20"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          stroke-width="1.9"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="m10 6 6 6-6 6" />
        </svg>
      </button>
    </div>
  </div>
</div>
