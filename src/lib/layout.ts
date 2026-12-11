/**
 * All room geometry in one place. The SVG map is drawn from this data.
 *
 * Coordinates are centimetres in the SVG viewBox. One unit is one centimetre.
 * The room interior is 600 x 380; the door recess adds 80 below the bottom
 * wall and the margins leave room for the Window and Door captions. The map
 * therefore keeps its real ratio: no stretching on phones.
 *
 * Measured from the lidar scan: origin is the inside top-left corner, x to the
 * right, y downward from the window wall. Window top, door bottom, A/B left,
 * C vertical middle, D/E right.
 */

export interface Desk {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Seat {
  number: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ObjectKind = 'rect' | 'tree' | 'drawers' | 'fpga';

export interface RoomObject {
  id: string;
  kind: ObjectKind;
  x: number;
  y: number;
  width: number;
  height: number;
  labelLines: string[];
  ariaLabel: string;
  /** Rotate the label by -90 degrees (narrow objects). */
  rotatedLabel?: boolean;
}

export const ROOM_WIDTH = 600;
export const ROOM_HEIGHT = 542;

/**
 * Seat tile in viewBox units. Depth is 80 cm so the tile still clears the desk
 * edge by 4 cm while staying big enough to tap; width leaves a 6 cm gap on the
 * tightest 75 cm pitch (seats 4/5 and 9/10) so the tiles keep at least 4 px of
 * separation on a 360 px phone. The rotated phone map is scaled from these
 * same units.
 */
export const SEAT_WIDTH = 69;
export const SEAT_HEIGHT = 80;

/** Room interior starts 42 units down to leave space for the Window caption. */
export const room = {
  x: 0,
  y: 42,
  width: 600,
  height: 380,
  outline: 'M0 42H600V422H358V502H243V422H0Z',
  window: { x: 245, y: 42, width: 118, height: 8 },
  windowLabel: { x: 304, y: 22, text: 'Window' },
  door: { x: 243, y: 422, width: 115, height: 80 },
  doorLeaf: { x: 255.5, y: 494, width: 90, height: 6 },
  doorLabel: { x: 300.5, y: 530, text: 'Door' },
  cupboards: [
    { x: 0, y: 412, width: 243, height: 10 },
    { x: 358, y: 412, width: 242, height: 10 }
  ]
} as const;

/** Heights in cm for the 3D room. The flat map ignores them. */
export const heights = {
  room: 290,
  desk: 75,
  seat: 45,
  plumjuice: 110,
  sideDesk: 75,
  printer: 50,
  fpga: 60,
  drawers: 65,
  cupboard: 240,
  coatRack: 175,
  box: 60,
  tree: 90
} as const;

/** Vertical extent of the wall openings, cm above the floor. */
export const wallOpenings = {
  window: { bottom: 80, top: 240 },
  door: { bottom: 0, top: 205 }
} as const;

/**
 * Room items the flat map does not draw. Floor coordinates in cm with the same
 * origin as the map: the whiteboard sits on the window wall, the coat rack in
 * the south-west corner and the cardboard box in the north-west corner.
 */
export const fixtures = {
  whiteboard: { x: 20, y: 0, width: 157, depth: 2, bottom: 95, top: 195 },
  coatRack: { x: 4, y: 348, width: 20, depth: 20 },
  cardboardBox: { x: 5, y: 5, width: 30, depth: 30 }
} as const;

export const desks: Desk[] = [
  { id: 'A', label: 'A', x: 5, y: 152, width: 160, height: 80 },
  { id: 'B', label: 'B', x: 5, y: 232, width: 160, height: 80 },
  { id: 'C', label: 'C', x: 362, y: 152, width: 80, height: 160 },
  { id: 'D', label: 'D', x: 442, y: 152, width: 158, height: 80 },
  { id: 'E', label: 'E', x: 442, y: 232, width: 158, height: 80 }
];

/**
 * Seats numbered row by row: top 1-5 left to right, bottom 6-10.
 * Centres are the measured chair centres converted to centimetres. The top
 * row starts 26 cm below the window wall and ends 4 cm before the desk edge;
 * the bottom row starts 5 cm after it and keeps its measured centre.
 */
export const seats: Seat[] = [
  { number: 1, x: 10.5, y: 68, width: SEAT_WIDTH, height: SEAT_HEIGHT },
  { number: 2, x: 90.5, y: 68, width: SEAT_WIDTH, height: SEAT_HEIGHT },
  { number: 3, x: 367.5, y: 68, width: SEAT_WIDTH, height: SEAT_HEIGHT },
  { number: 4, x: 450.5, y: 68, width: SEAT_WIDTH, height: SEAT_HEIGHT },
  { number: 5, x: 525.5, y: 68, width: SEAT_WIDTH, height: SEAT_HEIGHT },
  { number: 6, x: 10.5, y: 317, width: SEAT_WIDTH, height: SEAT_HEIGHT },
  { number: 7, x: 90.5, y: 317, width: SEAT_WIDTH, height: SEAT_HEIGHT },
  { number: 8, x: 367.5, y: 317, width: SEAT_WIDTH, height: SEAT_HEIGHT },
  { number: 9, x: 450.5, y: 317, width: SEAT_WIDTH, height: SEAT_HEIGHT },
  { number: 10, x: 525.5, y: 317, width: SEAT_WIDTH, height: SEAT_HEIGHT }
];

/** Passage objects, drawn from the same data as the desks and seats. */
export const roomObjects: RoomObject[] = [
  {
    id: 'plumjuice',
    kind: 'rect',
    x: 165,
    y: 127,
    width: 60,
    height: 60,
    labelLines: ['plumjuice'],
    ariaLabel: 'plumjuice cart'
  },
  {
    id: 'tree-desk',
    kind: 'rect',
    x: 165,
    y: 192,
    width: 60,
    height: 50,
    labelLines: [],
    ariaLabel: 'side desk with the Christmas tree'
  },
  {
    id: 'tree',
    kind: 'tree',
    x: 207,
    y: 236,
    width: 18,
    height: 18,
    labelLines: [],
    ariaLabel: 'Christmas tree'
  },
  {
    id: 'printer',
    kind: 'rect',
    x: 165,
    y: 247,
    width: 60,
    height: 40,
    labelLines: ['3D printer'],
    ariaLabel: '3D printer'
  },
  {
    id: 'side-desk',
    kind: 'rect',
    x: 165,
    y: 287,
    width: 60,
    height: 30,
    labelLines: [],
    ariaLabel: 'small side desk'
  },
  {
    id: 'drawers-top',
    kind: 'drawers',
    x: 312,
    y: 152,
    width: 50,
    height: 45,
    labelLines: [],
    ariaLabel: 'side desk with drawers'
  },
  {
    id: 'grecale',
    kind: 'fpga',
    x: 312,
    y: 197,
    width: 50,
    height: 35,
    labelLines: ['grecale'],
    ariaLabel: 'grecale FPGA computer, front towards the Christmas tree'
  },
  {
    id: 'maestrale',
    kind: 'fpga',
    x: 312,
    y: 232,
    width: 50,
    height: 35,
    labelLines: ['maestrale'],
    ariaLabel: 'maestrale FPGA computer, front towards the Christmas tree'
  },
  {
    id: 'drawers-bottom',
    kind: 'drawers',
    x: 312,
    y: 267,
    width: 50,
    height: 45,
    labelLines: [],
    ariaLabel: 'side desk with drawers'
  }
];
