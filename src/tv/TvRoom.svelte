<script lang="ts">
  /**
   * The 3D room of the wall display: the habbo room at a fixed view, no controls,
   * the light following the real hour, the people of the current hour on their
   * seats, and now and then a visitor who walks in through the door.
   *
   * Cheap on purpose for a small ARM board: pixel ratio 1, at most 30 frames a
   * second (the room parks when nothing moves), one WebGL context that is torn
   * down with the component (the display unmounts it at night). When WebGL is
   * not available the plan of the room takes its place.
   */
  import type { Component } from 'svelte';
  import type { WeekData } from '../lib/api';
  import { occupantsAt } from '../lib/occupancy';
  import { daylightAt } from '../lib/daylight';
  import { planAt } from '../lib/plan';
  import type { RoomHandle } from '../lib/room3d/index';
  import type { VisitorLayer } from '../lib/room3d/visitor-layer';
  import { roomSpec } from '../lib/room3d/spec';
  import { planVisit } from '../lib/room3d/walk';
  import { chooseSeat, dueVisit, EASTER_EGGS, visitsForDate, type Visit } from './easter-eggs';

  let {
    week,
    date,
    hourFloat,
    hourInt,
    minuteOfDay
  }: {
    week: WeekData;
    date: string;
    hourFloat: number;
    hourInt: number;
    minuteOfDay: number;
  } = $props();

  const params = new URLSearchParams(window.location.search);
  /** ?fallback=1 shows the 2D plan, for tests and screenshots. */
  const forceFallback = params.get('fallback') === '1';
  /** ?visit=desensi or ?visit=pontarelli:6 starts one visit right after the room is up (tests, screenshots). */
  const forcedVisit = params.get('visit');
  /** ?lite=1 draws the people on the room grid only: cheaper on a weak GPU, a little less detail. */
  const lite = params.get('lite') === '1';
  /** After this many lost contexts inside a minute the plan stays. */
  const MAX_LOSSES = 3;

  let canvas = $state<HTMLCanvasElement | undefined>(undefined);
  let room = $state<RoomHandle | null>(null);
  let ready = $state(false);
  let failed = $state(forceFallback);
  let mountKey = $state(0);
  let lossTimes: number[] = [];
  let visitors: VisitorLayer | null = null;
  const started = new Set<string>();
  let startedDate = '';
  let forcedDone = false;

  let occupants = $derived(occupantsAt(week, date, hourInt));
  /** The light slides once a minute: finer steps change nothing the eye can see. */
  let lightHour = $derived(Math.round(hourFloat * 60) / 60);
  let visits = $derived(visitsForDate(date, EASTER_EGGS));

  // ---- mount -----------------------------------------------------------
  $effect(() => {
    const element = canvas;
    void mountKey;
    if (!element || failed) return;

    let cancelled = false;
    let mounted: RoomHandle | null = null;
    const onLost = (event: Event): void => {
      // The GPU process dropped the context. A new canvas gets a new one; after
      // a few losses in a minute the plan takes over until the daily reload.
      event.preventDefault();
      const nowTs = Date.now();
      lossTimes = [...lossTimes.filter((t) => nowTs - t < 60_000), nowTs];
      if (lossTimes.length >= MAX_LOSSES) failed = true;
      else mountKey += 1;
    };
    element.addEventListener('webglcontextlost', onLost);

    void (async () => {
      try {
        const [{ mountRoom }, { createVisitorLayer }] = await Promise.all([
          import('../lib/room3d/index'),
          import('../lib/room3d/visitor-layer')
        ]);
        const handle = await mountRoom(element, {
          theme: 'habbo',
          view: 0,
          zoom: 1,
          quality: 'low',
          maxPixelRatio: 1,
          maxFps: 30,
          controlReservePx: 0,
          avatarScale: lite ? 1 : undefined,
          extras: (context) => {
            visitors = createVisitorLayer(context);
            return visitors;
          }
        });
        if (cancelled) {
          handle.dispose();
          return;
        }
        mounted = handle;
        room = handle;
        ready = true;
      } catch (error) {
        console.error('3D room failed to start, showing the plan', error);
        if (!cancelled) failed = true;
      }
    })();

    return () => {
      cancelled = true;
      element.removeEventListener('webglcontextlost', onLost);
      mounted?.dispose();
      room = null;
      visitors = null;
      ready = false;
    };
  });

  // ---- the room follows the data and the clock ---------------------------
  $effect(() => {
    if (!room) return;
    room.setDate(date);
  });

  $effect(() => {
    if (!room) return;
    room.setHour(lightHour);
  });

  $effect(() => {
    if (!room) return;
    const states = new Map<number, 'free' | 'taken'>();
    for (let seat = 1; seat <= 10; seat += 1) states.set(seat, occupants.has(seat) ? 'taken' : 'free');
    room.setSeatStates(states);
    void room.setOccupants(occupants);
  });

  // ---- easter eggs ---------------------------------------------------------
  function seatPoint(seat: number): { x: number; z: number } | null {
    const spot = roomSpec().seats.find((entry) => entry.number === seat);
    return spot ? { x: spot.x / 100, z: spot.y / 100 } : null;
  }

  async function beginVisit(visit: Visit, forcedSeat: number | null = null): Promise<void> {
    if (!visitors) return;
    const seat = forcedSeat ?? chooseSeat(visit, [...occupants.keys()]);
    const point = seat === null ? null : seatPoint(seat);
    const plan = planVisit(point, visit.stay);
    if (!plan) return;
    await visitors.start({ id: visit.id, key: visit.key, name: visit.name, plan });
  }

  $effect(() => {
    if (!room || !visitors) return;
    if (startedDate !== date) {
      started.clear();
      startedDate = date;
    }
    if (visitors.active().length > 0) return;
    const due = dueVisit(visits, minuteOfDay, started);
    if (!due) return;
    started.add(due.id);
    void beginVisit(due);
  });

  $effect(() => {
    if (!room || !visitors || !forcedVisit || forcedDone) return;
    forcedDone = true;
    const [key, seatText] = forcedVisit.split(':');
    const egg = EASTER_EGGS.find((entry) => entry.key === key) ?? EASTER_EGGS[0];
    const seat = seatText ? Number(seatText) : null;
    const visit: Visit = {
      id: `forced-${egg.key}`,
      key: egg.key,
      name: egg.name,
      startMinute: minuteOfDay,
      kind: seat ? 'desk' : 'chat',
      seatPick: 0,
      stay: 30
    };
    setTimeout(() => void beginVisit(visit, seat && Number.isFinite(seat) ? seat : null), 1500);
  });

  // ---- fallback: the 2D plan --------------------------------------------------
  let Plan = $state<Component<any> | null>(null);
  let planWidth = $state(0);

  $effect(() => {
    if (!failed || Plan) return;
    void import('../components/FloorPlan.svelte').then((module) => {
      Plan = module.default as Component<any>;
    });
  });

  let planSeats = $derived(failed ? planAt(week, date, hourInt, '') : []);
</script>

<div class="room">
  {#if failed}
    <div class="plan" bind:clientWidth={planWidth}>
      {#if Plan && planWidth > 0}
        <Plan
          mode="wide"
          scale={planWidth / 624}
          seats={planSeats}
          selected={null}
          label="Plan of room 310"
          seatLabel={(seat: { seat: number }) => `Seat ${seat.seat}`}
          onSelect={() => undefined}
          daylight={daylightAt(hourInt)}
          {date}
          hour={hourInt}
          live={true}
        />
      {/if}
    </div>
  {:else}
    {#key mountKey}
      <canvas class="canvas" bind:this={canvas} aria-hidden="true"></canvas>
    {/key}
    {#if !ready}
      <p class="room-loading" role="status">Loading the room…</p>
    {/if}
  {/if}
</div>

<style>
  .room {
    position: absolute;
    inset: 0;
  }

  .canvas {
    display: block;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }

  .plan {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    background: var(--page);
  }
</style>
