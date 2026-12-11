/**
 * The room as 3D data: floor coordinates in centimetres, origin inside the
 * top-left corner, x along the window wall, y towards the door, z up.
 *
 * layout.ts keeps a 42 cm caption margin above the window wall for the flat
 * map, so every map y is shifted by `room.y` here. Boxes are axis aligned:
 * x, y and z are the minimum corner; w runs along x, d along y and h along z.
 * Wall openings are measured along their wall (x on the north and south
 * walls, y on the east and west walls).
 */

import {
  desks,
  fixtures,
  heights,
  room,
  roomObjects,
  seats,
  wallOpenings,
  type RoomObject
} from '../layout';

export interface Box {
  id: string;
  kind: string;
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  h: number;
  facing?: 'n' | 'e' | 's' | 'w';
}

export interface RoomSpec {
  width: 600;
  depth: 380;
  height: 290;
  walls: WallSpec[];
  boxes: Box[];
  seats: SeatSpec[];
}

export interface WallSpec {
  side: 'n' | 'e' | 's' | 'w';
  colour: 'white' | 'red';
  openings: { kind: 'window' | 'door'; from: number; to: number; bottom: number; top: number }[];
}

export interface SeatSpec {
  number: number;
  x: number;
  y: number;
  facing: 'n' | 's' | 'e' | 'w';
  desk: string;
}

type Facing = 'n' | 'e' | 's' | 'w';

/** Height of the flat map's caption margin above the window wall. */
const FLOOR_Y = room.y;

/** Chair footprint, cm. The seat height lives in `heights.seat`. */
const CHAIR_SIZE = 45;

/** Seat 1-5 sit north of their desk and face south; 6-10 the other way. */
const seatFacing: Record<number, Facing> = {
  1: 's',
  2: 's',
  3: 's',
  4: 's',
  5: 's',
  6: 'n',
  7: 'n',
  8: 'n',
  9: 'n',
  10: 'n'
};

const seatDesk: Record<number, string> = {
  1: 'A',
  2: 'A',
  3: 'C',
  4: 'D',
  5: 'D',
  6: 'B',
  7: 'B',
  8: 'C',
  9: 'E',
  10: 'E'
};

/** Desk fronts face their chair row. Desk C is vertical and has no single front. */
const deskFacing: Record<string, Facing | undefined> = {
  A: 'n',
  B: 's',
  D: 'n',
  E: 's'
};

interface MapRectLike {
  x: number;
  y: number;
  width: number;
  height: number;
}

function roomObject(id: string): RoomObject {
  const found = roomObjects.find((item) => item.id === id);
  if (!found) {
    throw new Error(`layout.ts has no room object "${id}"`);
  }
  return found;
}

/** Turn a rectangle from the flat map (with its y offset) into a 3D box. */
function boxFromMap(
  id: string,
  kind: string,
  rect: MapRectLike,
  h: number,
  options: { z?: number; facing?: Facing } = {}
): Box {
  const box: Box = {
    id,
    kind,
    x: rect.x,
    y: rect.y - FLOOR_Y,
    z: options.z ?? 0,
    w: rect.width,
    d: rect.height,
    h
  };
  if (options.facing) {
    box.facing = options.facing;
  }
  return box;
}

export function roomSpec(): RoomSpec {
  const boxes: Box[] = [];

  for (const desk of desks) {
    boxes.push(
      boxFromMap(`desk-${desk.id}`, 'desk', desk, heights.desk, {
        facing: deskFacing[desk.id]
      })
    );
  }

  // Object column x 165-225: plumjuice cart, side desk with the tree, the 3D
  // printer on its own side desk, then the small side desk.
  const plumjuice = roomObject('plumjuice');
  boxes.push(boxFromMap(plumjuice.id, 'plumjuice', plumjuice, heights.plumjuice));

  const treeDesk = roomObject('tree-desk');
  boxes.push(boxFromMap(treeDesk.id, 'side-desk', treeDesk, heights.sideDesk));

  const tree = roomObject('tree');
  boxes.push({
    id: tree.id,
    kind: 'tree',
    // The map draws the tree as a triangle with its base at tree.y; the 3D
    // pot stands just behind that base, on top of the side desk.
    x: tree.x - tree.width / 2,
    y: tree.y - FLOOR_Y - tree.height,
    z: heights.sideDesk,
    w: tree.width,
    d: tree.height,
    h: heights.tree
  });

  const printer = roomObject('printer');
  boxes.push(
    boxFromMap('printer-desk', 'side-desk', printer, heights.sideDesk)
  );
  boxes.push(
    boxFromMap(printer.id, 'printer', printer, heights.printer, {
      z: heights.sideDesk,
      facing: 'e'
    })
  );

  const sideDesk = roomObject('side-desk');
  boxes.push(boxFromMap(sideDesk.id, 'side-desk', sideDesk, heights.sideDesk));

  // Drawers column x 312-362, front towards the passage.
  const drawersTop = roomObject('drawers-top');
  boxes.push(
    boxFromMap(drawersTop.id, 'drawers', drawersTop, heights.drawers, {
      facing: 'w'
    })
  );

  const grecale = roomObject('grecale');
  boxes.push(
    boxFromMap(grecale.id, 'fpga', grecale, heights.fpga, { facing: 'w' })
  );

  const maestrale = roomObject('maestrale');
  boxes.push(
    boxFromMap(maestrale.id, 'fpga', maestrale, heights.fpga, { facing: 'w' })
  );

  const drawersBottom = roomObject('drawers-bottom');
  boxes.push(
    boxFromMap(drawersBottom.id, 'drawers', drawersBottom, heights.drawers, {
      facing: 'w'
    })
  );

  boxes.push({
    id: 'whiteboard',
    kind: 'whiteboard',
    x: fixtures.whiteboard.x,
    y: fixtures.whiteboard.y,
    z: fixtures.whiteboard.bottom,
    w: fixtures.whiteboard.width,
    d: fixtures.whiteboard.depth,
    h: fixtures.whiteboard.top - fixtures.whiteboard.bottom,
    facing: 's'
  });

  room.cupboards.forEach((cupboard, index) => {
    boxes.push(
      boxFromMap(
        `cupboard-${index === 0 ? 'left' : 'right'}`,
        'cupboard',
        cupboard,
        heights.cupboard,
        { facing: 'n' }
      )
    );
  });

  boxes.push({
    id: 'coat-rack',
    kind: 'coat-rack',
    x: fixtures.coatRack.x,
    y: fixtures.coatRack.y,
    z: 0,
    w: fixtures.coatRack.width,
    d: fixtures.coatRack.depth,
    h: heights.coatRack
  });

  boxes.push({
    id: 'box',
    kind: 'box',
    x: fixtures.cardboardBox.x,
    y: fixtures.cardboardBox.y,
    z: 0,
    w: fixtures.cardboardBox.width,
    d: fixtures.cardboardBox.depth,
    h: heights.box
  });

  boxes.push(
    boxFromMap('door-recess', 'door-recess', room.door, 0, { facing: 'n' })
  );

  const seatSpecs: SeatSpec[] = seats.map((seat) => ({
    number: seat.number,
    x: seat.x + seat.width / 2,
    y: seat.y + seat.height / 2 - FLOOR_Y,
    facing: seatFacing[seat.number],
    desk: seatDesk[seat.number]
  }));

  for (const seat of seatSpecs) {
    boxes.push({
      id: `chair-${seat.number}`,
      kind: 'chair',
      x: seat.x - CHAIR_SIZE / 2,
      y: seat.y - CHAIR_SIZE / 2,
      z: 0,
      w: CHAIR_SIZE,
      d: CHAIR_SIZE,
      h: heights.seat,
      facing: seat.facing
    });
  }

  const walls: WallSpec[] = [
    {
      side: 'n',
      colour: 'white',
      openings: [
        {
          kind: 'window',
          from: room.window.x,
          to: room.window.x + room.window.width,
          bottom: wallOpenings.window.bottom,
          top: wallOpenings.window.top
        }
      ]
    },
    { side: 'e', colour: 'white', openings: [] },
    {
      side: 's',
      colour: 'white',
      openings: [
        {
          kind: 'door',
          from: room.door.x,
          to: room.door.x + room.door.width,
          bottom: wallOpenings.door.bottom,
          top: wallOpenings.door.top
        }
      ]
    },
    { side: 'w', colour: 'red', openings: [] }
  ];

  return {
    width: 600,
    depth: 380,
    height: heights.room,
    walls,
    boxes,
    seats: seatSpecs
  };
}
