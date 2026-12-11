/**
 * Map geometry for the two orientations of the floor plan.
 *
 * `wide` is the original plan drawn from layout.ts: window at the top, door at
 * the bottom. `phone` is the same plan rotated 90 degrees counter-clockwise in
 * room coordinates so the window wall is on the left and the door recess is on
 * the right. The phone view uses a rotated viewBox (room depth plus door recess
 * wide, room length tall) and every piece of text is placed upright, not
 * counter-rotated with the drawing.
 */

import {
  ROOM_HEIGHT,
  ROOM_WIDTH,
  desks,
  room,
  roomObjects,
  seats
} from './layout';

export type MapMode = 'wide' | 'phone';

export interface MapRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MapLabel {
  text: string;
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
  baseline?: 'central';
}

export interface MapLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface MapSeat {
  number: number;
  rect: MapRect;
  numberPos: { x: number; y: number };
  namePos: { x: number; y: number };
  clip: MapRect;
  dot: { cx: number; cy: number };
  mark: { x: number; y: number };
  partialFree: { x: number; y: number };
  partialRange: { x: number; y: number };
  partialOne: { x: number; y: number };
}

export interface MapDesk {
  id: string;
  label: string;
  rect: MapRect;
  labelPos: { x: number; y: number };
}

export interface MapObject {
  id: string;
  kind: string;
  ariaLabel: string;
  rect?: MapRect;
  fpgaInner?: MapRect;
  drawerLines?: MapLine[];
  tree?: { trunk: MapRect; polygon: string };
  labels: MapLabel[];
}

export interface MapLayout {
  mode: MapMode;
  viewBox: string;
  floorPath: string;
  window: MapRect;
  windowLabel: MapLabel;
  doorLeaf: MapRect;
  doorLabel: MapLabel;
  cupboards: MapRect[];
  desks: MapDesk[];
  objects: MapObject[];
  seats: MapSeat[];
}

/**
 * Rotate a point 90 degrees counter-clockwise in room coordinates. The source
 * data keeps the wide view's 42-unit caption margin above the window wall, so
 * y is rebased on room.y first. Room x runs 0..600 left to right, room y runs
 * 0..380 from the window wall to the door wall; the door recess sits below 380.
 */
function rotatedPoint(x: number, y: number): { x: number; y: number } {
  return {
    x: y - room.y,
    y: ROOM_WIDTH - x
  };
}

function rotatedRect(rect: {
  x: number;
  y: number;
  width: number;
  height: number;
}): MapRect {
  return {
    x: rect.y - room.y,
    y: ROOM_WIDTH - (rect.x + rect.width),
    width: rect.height,
    height: rect.width
  };
}

function centeredLabels(object: {
  x: number;
  y: number;
  width: number;
  height: number;
  labelLines: string[];
}): MapLabel[] {
  const lineHeight = 12;
  const start =
    object.y + object.height / 2 - ((object.labelLines.length - 1) * lineHeight) / 2 + 4;
  return object.labelLines.map((text, index) => ({
    text,
    x: object.x + object.width / 2,
    y: start + index * lineHeight,
    anchor: 'middle'
  }));
}

function phoneObjectLabels(id: string, text: string): MapLabel[] {
  // Upright labels that touch their own object. The machines' fronts face the
  // passage below the drawers column, so grecale and maestrale share one
  // baseline just under that row, split at the boundary between the machines;
  // the cart labels sit just above their own object. Labels that cannot fit
  // are omitted and keep only the object's accessible name.
  switch (id) {
    case 'plumjuice':
      return [{ text, x: 115, y: 369, anchor: 'middle' }];
    case 'printer':
      return [{ text, x: 225, y: 369, anchor: 'middle' }];
    case 'grecale':
      return [{ text, x: 188, y: 300, anchor: 'end' }];
    case 'maestrale':
      return [{ text, x: 192, y: 300, anchor: 'start' }];
    default:
      return [];
  }
}

function wideSeat(seat: (typeof seats)[number]): MapSeat {
  return {
    number: seat.number,
    rect: {
      x: seat.x,
      y: seat.y,
      width: seat.width,
      height: seat.height
    },
    numberPos: { x: seat.x + 12, y: seat.y + 36 },
    namePos: { x: seat.x + 4, y: seat.y + seat.height - 14 },
    clip: {
      x: seat.x,
      y: seat.y + seat.height - 32,
      width: seat.width,
      height: 24
    },
    dot: { cx: seat.x + seat.width - 14, cy: seat.y + 14 },
    mark: { x: seat.x + seat.width - 26, y: seat.y + 10 },
    partialFree: { x: seat.x + 4, y: seat.y + seat.height - 30 },
    partialRange: { x: seat.x + 4, y: seat.y + seat.height - 10 },
    partialOne: { x: seat.x + 4, y: seat.y + seat.height - 14 }
  };
}

function phoneSeat(seat: (typeof seats)[number]): MapSeat {
  const rect = rotatedRect(seat);
  return {
    number: seat.number,
    rect,
    numberPos: { x: rect.x + 9, y: rect.y + 24 },
    namePos: { x: rect.x + 5, y: rect.y + 55 },
    clip: {
      x: rect.x + 3,
      y: rect.y + 42,
      width: rect.width - 6,
      height: 22
    },
    dot: { cx: rect.x + rect.width - 14, cy: rect.y + 14 },
    mark: { x: rect.x + rect.width - 26, y: rect.y + 10 },
    partialFree: { x: rect.x + 5, y: rect.y + 42 },
    partialRange: { x: rect.x + 5, y: rect.y + 58 },
    partialOne: { x: rect.x + 5, y: rect.y + 55 }
  };
}

// Room 600 x 380 rotated counter-clockwise: window wall x 0, door wall x 380,
// door recess x 380..460 between y 242 and y 357.
const phoneFloorPath =
  'M0 600L0 0L380 0L380 242L460 242L460 357L380 357L380 600Z';

function wideLayout(): MapLayout {
  return {
    mode: 'wide',
    viewBox: `0 0 ${ROOM_WIDTH} ${ROOM_HEIGHT}`,
    floorPath: room.outline,
    window: { ...room.window },
    windowLabel: {
      text: room.windowLabel.text,
      x: room.windowLabel.x,
      y: room.windowLabel.y,
      anchor: 'middle'
    },
    doorLeaf: { ...room.doorLeaf },
    doorLabel: {
      text: room.doorLabel.text,
      x: room.doorLabel.x,
      y: room.doorLabel.y,
      anchor: 'middle'
    },
    cupboards: room.cupboards.map((cupboard) => ({ ...cupboard })),
    desks: desks.map((desk) => ({
      id: desk.id,
      label: desk.label,
      rect: {
        x: desk.x,
        y: desk.y,
        width: desk.width,
        height: desk.height
      },
      labelPos: {
        x: desk.x + desk.width / 2,
        y: desk.y + desk.height / 2
      }
    })),
    objects: roomObjects.map((object) => {
      if (object.kind === 'tree') {
        return {
          id: object.id,
          kind: object.kind,
          ariaLabel: object.ariaLabel,
          tree: {
            trunk: {
              x: object.x - 2,
              y: object.y,
              width: 4,
              height: object.height * 0.3
            },
            polygon: `${object.x - object.width / 2},${object.y} ${object.x + object.width / 2},${object.y} ${object.x},${object.y - object.height}`
          },
          labels: []
        };
      }
      if (object.kind === 'fpga') {
        return {
          id: object.id,
          kind: object.kind,
          ariaLabel: object.ariaLabel,
          rect: {
            x: object.x,
            y: object.y,
            width: object.width,
            height: object.height
          },
          fpgaInner: {
            x: object.x + 2,
            y: object.y + 4,
            width: 5,
            height: object.height - 8
          },
          labels: [
            {
              text: object.labelLines[0],
              x: object.x - 4,
              y: object.y + object.height / 2,
              anchor: 'end',
              baseline: 'central'
            }
          ]
        };
      }
      return {
        id: object.id,
        kind: object.kind,
        ariaLabel: object.ariaLabel,
        rect: {
          x: object.x,
          y: object.y,
          width: object.width,
          height: object.height
        },
        drawerLines:
          object.kind === 'drawers'
            ? [
                {
                  x1: object.x + 5,
                  y1: object.y + object.height * 0.38,
                  x2: object.x + object.width - 5,
                  y2: object.y + object.height * 0.38
                },
                {
                  x1: object.x + 5,
                  y1: object.y + object.height * 0.7,
                  x2: object.x + object.width - 5,
                  y2: object.y + object.height * 0.7
                }
              ]
            : [],
        labels: centeredLabels(object)
      };
    }),
    seats: seats.map(wideSeat)
  };
}

function phoneLayout(): MapLayout {
  return {
    mode: 'phone',
    viewBox: '0 -4 460 608',
    floorPath: phoneFloorPath,
    window: rotatedRect(room.window),
    windowLabel: {
      text: room.windowLabel.text,
      x: 12,
      y: 300,
      anchor: 'start'
    },
    doorLeaf: rotatedRect(room.doorLeaf),
    doorLabel: {
      text: room.doorLabel.text,
      x: 450,
      y: 300,
      anchor: 'end'
    },
    cupboards: room.cupboards.map((cupboard) => rotatedRect(cupboard)),
    desks: desks.map((desk) => {
      const rect = rotatedRect(desk);
      return {
        id: desk.id,
        label: desk.label,
        rect,
        labelPos: {
          x: rect.x + rect.width / 2,
          y: rect.y + rect.height / 2
        }
      };
    }),
    objects: roomObjects.map((object) => {
      if (object.kind === 'tree') {
        const base = rotatedPoint(object.x, object.y);
        return {
          id: object.id,
          kind: object.kind,
          ariaLabel: object.ariaLabel,
          tree: {
            trunk: {
              x: base.x - 2,
              y: base.y,
              width: 4,
              height: object.height * 0.3
            },
            // Upright on screen, not rotated with the plan: apex up.
            polygon: `${base.x - object.width / 2},${base.y} ${base.x + object.width / 2},${base.y} ${base.x},${base.y - object.height}`
          },
          labels: []
        };
      }
      const rect = rotatedRect(object);
      if (object.kind === 'fpga') {
        return {
          id: object.id,
          kind: object.kind,
          ariaLabel: object.ariaLabel,
          rect,
          // The front panel faces the passage and the Christmas tree. After the
          // rotation that is the bottom edge of the rotated machine.
          fpgaInner: {
            x: rect.x + 4,
            y: rect.y + rect.height - 7,
            width: rect.width - 8,
            height: 5
          },
          labels: phoneObjectLabels(object.id, object.labelLines[0])
        };
      }
      const drawers = object.kind === 'drawers';
      return {
        id: object.id,
        kind: object.kind,
        ariaLabel: object.ariaLabel,
        rect,
        drawerLines: drawers
          ? [
              {
                x1: rect.x + rect.width * 0.38,
                y1: rect.y + 5,
                x2: rect.x + rect.width * 0.38,
                y2: rect.y + rect.height - 5
              },
              {
                x1: rect.x + rect.width * 0.7,
                y1: rect.y + 5,
                x2: rect.x + rect.width * 0.7,
                y2: rect.y + rect.height - 5
              }
            ]
          : [],
        labels: phoneObjectLabels(object.id, object.labelLines[0])
      };
    }),
    seats: seats.map(phoneSeat)
  };
}

export const mapLayouts: Record<MapMode, MapLayout> = {
  wide: wideLayout(),
  phone: phoneLayout()
};
