import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { BOARD_FACE as FACE_3D, BOARD_FACE_HEIGHT, BOARD_FACE_WIDTH } from '../lib/room3d/whiteboard';
import { BOARD_HEIGHT, BOARD_WIDTH } from '../../worker/whiteboard';
import { BOARD_FACE, BOARD_SOURCE, BoardSync, boardGeometry, boostInk, columnDrop } from './board';
import { Layout, type LayoutData } from './layout';

const layout = new Layout(JSON.parse(readFileSync('public/tv-pi/layout.json', 'utf8')) as LayoutData);

describe('board geometry (draw-rect mapping)', () => {
  it('uses the board face of the 3D room and the size the worker accepts', () => {
    expect(BOARD_FACE).toEqual(FACE_3D);
    expect(BOARD_SOURCE).toEqual({ width: BOARD_WIDTH, height: BOARD_HEIGHT });
    expect(BOARD_FACE.x1 - BOARD_FACE.x0).toBeCloseTo(BOARD_FACE_WIDTH, 6);
    expect(BOARD_FACE.y1 - BOARD_FACE.y0).toBeCloseTo(BOARD_FACE_HEIGHT, 6);
  });

  it('puts the board where the painted board is in the art (top left near 560, 250)', () => {
    const geo = boardGeometry(layout);
    expect(geo.x).toBeGreaterThan(550);
    expect(geo.x).toBeLessThan(570);
    expect(geo.y).toBeGreaterThan(245);
    expect(geo.y).toBeLessThan(260);
  });

  it('counts pixels on the art grid: 2 art units per pixel, 2:1 steps', () => {
    const geo = boardGeometry(layout);
    expect(geo.scale).toBe(2);
    expect(geo.cols).toBe(Math.round((BOARD_FACE_WIDTH * 121.28979591836736) / 2));
    expect(geo.rows).toBe(Math.round((BOARD_FACE_HEIGHT * 148.54905550315283) / 2));
    expect(geo.slope).toBeCloseTo(0.5, 3);
    expect(columnDrop(geo, 0)).toBe(0);
    expect(columnDrop(geo, 10)).toBe(5);
    // The sprite is the board plus the stairs of the top edge.
    expect(geo.width).toBe(geo.cols * geo.scale);
    expect(geo.height).toBe((geo.rows + columnDrop(geo, geo.cols - 1)) * geo.scale);
  });

  it('keeps the board inside the room picture', () => {
    const geo = boardGeometry(layout);
    expect(geo.x + geo.width).toBeLessThan(layout.width);
    expect(geo.y + geo.height).toBeLessThan(layout.height);
  });

  it('follows a different art scale', () => {
    const data = JSON.parse(JSON.stringify(layout.data)) as LayoutData;
    data.scale = 1;
    const geo = boardGeometry(new Layout(data));
    expect(geo.scale).toBe(1);
    expect(geo.cols).toBe(boardGeometry(layout).cols * 2);
  });
});

describe('boostInk', () => {
  it('darkens thin strokes and keeps white and black', () => {
    const data = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 200, 230, 240, 255]);
    boostInk(data, 2);
    expect([...data.slice(0, 4)]).toEqual([255, 255, 255, 255]);
    expect([...data.slice(4, 8)]).toEqual([0, 0, 0, 255]);
    expect([...data.slice(8, 12)]).toEqual([145, 205, 225, 255]);
  });
});

describe('BoardSync (fetch only when the version changes)', () => {
  function make() {
    const fetchPicture = vi.fn(async (version: number) => `picture-${version}`);
    const applied: (string | null)[] = [];
    const sync = new BoardSync<string, string>(
      fetchPicture,
      (picture) => `sprite-${picture}`,
      (sprite) => applied.push(sprite)
    );
    return { fetchPicture, applied, sync };
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('fetches once per new version, never again on later polls', async () => {
    const { fetchPicture, applied, sync } = make();
    sync.update(5);
    await settle();
    for (let poll = 0; poll < 20; poll += 1) sync.update(5);
    await settle();
    expect(fetchPicture).toHaveBeenCalledTimes(1);
    expect(applied).toEqual(['sprite-picture-5']);
    expect(sync.version).toBe(5);

    sync.update(6);
    await settle();
    expect(fetchPicture).toHaveBeenCalledTimes(2);
    expect(fetchPicture).toHaveBeenLastCalledWith(6);
    expect(applied).toEqual(['sprite-picture-5', 'sprite-picture-6']);
  });

  it('does nothing for an empty board that was never drawn, or an older server', async () => {
    const { fetchPicture, applied, sync } = make();
    sync.update(null);
    sync.update(undefined);
    await settle();
    expect(fetchPicture).not.toHaveBeenCalled();
    expect(applied).toEqual([]);
  });

  it('clears the drawing when the board becomes empty', async () => {
    const { applied, sync } = make();
    sync.update(2);
    await settle();
    sync.update(null);
    sync.update(null);
    expect(applied).toEqual(['sprite-picture-2', null]);
    expect(sync.version).toBeNull();
  });

  it('keeps the last good picture when a fetch fails, and retries on the next poll', async () => {
    const applied: (string | null)[] = [];
    let fail = true;
    const fetchPicture = vi.fn(async (version: number) => {
      if (fail && version === 2) throw new Error('offline');
      return `p${version}`;
    });
    const sync = new BoardSync<string, string>(fetchPicture, (p) => p, (s) => applied.push(s));
    sync.update(1);
    await settle();
    sync.update(2);
    await settle();
    expect(applied).toEqual(['p1']);
    expect(sync.version).toBe(1);
    fail = false;
    sync.update(2);
    await settle();
    expect(applied).toEqual(['p1', 'p2']);
    expect(fetchPicture).toHaveBeenCalledTimes(3);
  });

  it('runs one fetch at a time and drops a picture that is already old', async () => {
    const resolvers = new Map<number, (value: string) => void>();
    const fetchPicture = vi.fn(
      (version: number) => new Promise<string>((resolve) => resolvers.set(version, resolve))
    );
    const applied: (string | null)[] = [];
    const sync = new BoardSync<string, string>(fetchPicture, (p) => p, (s) => applied.push(s));
    sync.update(1);
    sync.update(2); // arrives while 1 loads
    sync.update(2);
    expect(fetchPicture).toHaveBeenCalledTimes(1);
    resolvers.get(1)?.('p1');
    await settle();
    // 2 is the newest: 1 is dropped, 2 is fetched next.
    expect(applied).toEqual([]);
    expect(fetchPicture).toHaveBeenCalledTimes(2);
    resolvers.get(2)?.('p2');
    await settle();
    expect(applied).toEqual(['p2']);
  });

  it('stops after destroy', async () => {
    const { fetchPicture, sync } = make();
    sync.destroy();
    sync.update(3);
    await settle();
    expect(fetchPicture).not.toHaveBeenCalled();
  });
});
