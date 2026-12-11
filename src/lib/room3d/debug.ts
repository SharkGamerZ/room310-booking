/**
 * Dev-only loader for `room3d-debug.html` at the project root.
 *
 * The page is served by Vite in development but is not an input of
 * `vite build`, so none of this reaches the app. It mounts the real room
 * through `mountRoom` and marks `window.__ready` for the screenshot scripts
 * in `design-shots/room3d/`.
 *
 * Query parameters:
 *   view=<0..3>          turn the room
 *   zoom=<1..3>          close up, centred on seat `zoomseat` (default 2)
 *   zoomseat=<1..10>     seat the close-up centres on
 *   seats=real           the owner's usual seat map (seat 9 empty)
 *   board=1             draw a demo drawing on the shared whiteboard (the face plane)
 *   hour=<8..20>         time of day (light, sun patch, sky, evening glow)
 *   date=YYYY-MM-DD      shown date (December: tree, snow, tree lights)
 *   motion=1             keep animations on (default off for stills)
 *   slow=<n>             run animations n times slower (stills of effects)
 *   hover=<seat>         hover one seat (ring and lift)
 *   late=<n,n,..>        seats whose person arrives 1.5 s after load (pop-in)
 *   focus=x,y,z          zoomed camera target in metres (default: seat 2)
 */

import { Vector3 } from 'three';
import type { Occupant } from '../occupancy';
import { fitZoom, viewAzimuth, type ViewIndex } from './camera';
import { mountRoom } from './index';
import type { SeatDiscState } from './scene';
import { roomSpec } from './spec';
import { ROOM_THEMES } from './theme';

declare global {
  interface Window {
    __ready?: boolean;
    __error?: string;
  }
}

const params = new URLSearchParams(window.location.search);
const theme = 'habbo';
const boardDemo = params.get('board') === '1';

const requested = Number(params.get('view') ?? '0');
const view = (Number.isFinite(requested)
  ? Math.min(3, Math.max(0, Math.round(requested)))
  : 0) as ViewIndex;

const requestedHour = params.get('hour');
const hourParam = requestedHour !== null && Number.isFinite(Number(requestedHour))
  ? Number(requestedHour)
  : null;
const dateParam = params.get('date') ?? '2026-12-10';
const motion = params.get('motion') === '1';
const slow = Number(params.get('slow') ?? '1');
const hoverParam = params.get('hover');
const lateSeats = new Set(
  (params.get('late') ?? '')
    .split(',')
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value > 0)
);

const requestedZoom = Number(params.get('zoom') ?? '1');
const zoom = Number.isFinite(requestedZoom)
  ? Math.min(3, Math.max(1, requestedZoom))
  : 1;

/** Every seat state once, so the discs and the selected ring are visible. */
const DEMO_STATES: [number, SeatDiscState][] = [
  [1, 'free'],
  [2, 'taken'],
  [3, 'mine'],
  [4, 'fixed'],
  [5, 'partial'],
  [6, 'released'],
  [7, 'unavailable'],
  [8, 'mine-fixed'],
  [9, 'free'],
  [10, 'taken']
];

/** Every person once; seat 9 stays free to show the free-seat marker. */
const REAL_OCCUPANTS: [number, string, boolean][] = [
  [1, 'Lorenzo', false],
  [2, 'Andrea', false],
  [3, 'Marco', false],
  [4, 'Francesco', false],
  [5, 'Vladimiro', false],
  [6, 'Matteo', false],
  [7, 'Elia', false],
  [8, 'Chiara', false],
  [10, 'Taha', false]
];

const DEMO_OCCUPANTS: [number, string, boolean][] = [
  [1, 'Lorenzo', false],
  [2, 'Matteo', false],
  [3, 'Chiara', false],
  [4, 'Francesco', false],
  [5, 'Vladimiro', false],
  [6, 'Guest', true],
  [7, 'Marco', false],
  [8, 'Andrea', false],
  [10, 'Taha', false]
];

function demoOccupants(): Map<number, Occupant> {
  const seatsParam = params.get('seats');
  // ?seats=visitor: the real people plus Pontarelli on the guest chair 9.
  const list: [number, string, boolean][] =
    seatsParam === 'visitor'
      ? [...REAL_OCCUPANTS, [9, 'Pontarelli', false]]
      : seatsParam === 'real'
        ? REAL_OCCUPANTS
        : DEMO_OCCUPANTS;
  return new Map(
    list.map(([seat, name, isGuest]) => [
      seat,
      { name, isGuest, personId: isGuest ? null : name.toLowerCase() }
    ])
  );
}

/** Seat centres, metres, without building a scene. */
const SEAT_POSITIONS = new Map(
  roomSpec().seats.map((seat) => [
    seat.number,
    new Vector3(seat.x / 100, 0, seat.y / 100)
  ])
);

/**
 * The renderer zooms around the room centre. Move the target to seat 2 by
 * panning the camera by the screen-space distance between the two, in pixels.
 */
function centreOnSeat(
  room: Awaited<ReturnType<typeof mountRoom>>,
  spec: ReturnType<typeof roomSpec>,
  elevation: number,
  seat: number
): void {
  if (zoom <= 1) {
    return;
  }
  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);
  const baseZoom = fitZoom(spec, width, height, elevation);
  const worldPerPixel = 1 / (baseZoom * zoom * height);

  const seatPosition = SEAT_POSITIONS.get(seat) ?? new Vector3();
  const focus = (params.get('focus') ?? '').split(',').map(Number);
  const target =
    focus.length === 3 && focus.every(Number.isFinite)
      ? new Vector3(focus[0], focus[1], focus[2])
      : new Vector3(seatPosition.x, 0.75, seatPosition.z);
  const centre = new Vector3(spec.width / 200, spec.height / 200, spec.depth / 200);
  const azimuth = viewAzimuth(view);
  const sinA = Math.sin(azimuth);
  const cosA = Math.cos(azimuth);
  const sinE = Math.sin(elevation);
  const cosE = Math.cos(elevation);
  const right = new Vector3(sinA, 0, -cosA);
  const up = new Vector3(-cosA * sinE, cosE, -sinA * sinE);
  const delta = target.clone().sub(centre);
  room.pan(-delta.dot(right) / worldPerPixel, delta.dot(up) / worldPerPixel);
}

/** A stand-in for a saved drawing: ink scribbles on white, same ratio as the board. */
function demoBoardImage(): HTMLCanvasElement {
  const board = document.createElement('canvas');
  board.width = 1000;
  board.height = 645;
  const context = board.getContext('2d');
  if (context) {
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, board.width, board.height);
    context.lineWidth = 8;
    context.lineCap = 'round';
    context.strokeStyle = '#1d4ed8';
    context.beginPath();
    context.moveTo(80, 120);
    context.bezierCurveTo(300, 20, 500, 220, 900, 100);
    context.stroke();
    context.strokeStyle = '#dc2626';
    context.beginPath();
    context.moveTo(120, 320);
    context.lineTo(880, 360);
    context.moveTo(200, 500);
    context.bezierCurveTo(400, 400, 600, 600, 840, 480);
    context.stroke();
  }
  return board;
}

async function main(): Promise<void> {
  const canvas = document.getElementById('room');
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error('missing #room canvas');
  }

  const room = await mountRoom(canvas, {
    theme,
    view,
    zoom,
    reducedMotion: !motion,
    timeScale: Number.isFinite(slow) && slow > 0 ? 1 / slow : 1
  });

  room.setSeatStates(new Map(DEMO_STATES));
  room.setSelected(3);
  if (boardDemo) {
    await room.setWhiteboard(demoBoardImage());
  }
  room.setDate(dateParam);
  if (hourParam !== null) {
    room.setHour(hourParam);
  }
  const everyone = demoOccupants();
  const first = new Map([...everyone].filter(([seat]) => !lateSeats.has(seat)));
  await room.setOccupants(first);
  if (lateSeats.size > 0) {
    window.setTimeout(() => {
      void room.setOccupants(everyone);
    }, 1500);
  }
  if (hoverParam !== null) {
    room.setHover(Number(hoverParam));
  }
  const requestedSeat = Number(params.get('zoomseat') ?? '2');
  centreOnSeat(
    room,
    roomSpec(),
    ROOM_THEMES[theme].elevation,
    Number.isFinite(requestedSeat) ? requestedSeat : 2
  );
  room.setView(view, false);

  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
  window.__ready = true;
}

main().catch((error: unknown) => {
  window.__error = String(error instanceof Error && error.stack ? error.stack : error);
  console.error(error);
});
