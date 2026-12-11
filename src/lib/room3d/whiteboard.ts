/**
 * The shared whiteboard on the north wall.
 *
 * The board is drawn in an overlay (WhiteboardOverlay.svelte) and the picture
 * comes back here as a texture on a plane laid just over the board face. The
 * layer also owns the click target and the hover frame.
 *
 * The room glb already paints a board (frame, tray, a few formulas and
 * magnets). While nobody has drawn on the shared board that painted board stays
 * as it is; a drawing covers the face, and the frame, tray and magnets stay
 * around it.
 *
 * Coordinates are the three.js room frame (metres, y up, north wall interior
 * at z = 0.04): the same numbers as the board in the room export.
 */

import {
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  Texture,
  LinearFilter,
  LinearMipmapLinearFilter,
  type Object3D,
  type Raycaster,
  type Intersection
} from 'three';
import { backWalls, type ViewIndex } from './camera';

/** The drawable face, in metres. Matches the 152 x 98 cm board (1.5515 ratio). */
export const BOARD_FACE = {
  x0: 0.47,
  x1: 1.99,
  y0: 0.92,
  y1: 1.9,
  /** Just in front of the painted marks (top at z = 0.0753). */
  z: 0.0765
} as const;

export const BOARD_FACE_WIDTH = BOARD_FACE.x1 - BOARD_FACE.x0;
export const BOARD_FACE_HEIGHT = BOARD_FACE.y1 - BOARD_FACE.y0;

/** Node names: the renderer's pick resolves a hit on the click target by name. */
export const WHITEBOARD_HIT_NAME = 'whiteboard-hit';

const HOVER_COLOUR = 0xf2b441;
const HOVER_GROW = 0.04;

/** Views that show the north wall full height (the board is on it). */
export function boardVisibleInView(k: ViewIndex): boolean {
  return backWalls(k).includes('n');
}

/**
 * Image elements and canvases only: three flips these on upload. An
 * ImageBitmap would come out upside down, so it is not accepted.
 */
export type BoardImage = HTMLImageElement | HTMLCanvasElement | OffscreenCanvas;

export interface WhiteboardLayer {
  readonly group: Group;
  /** Show a drawing, or null to go back to the painted board. */
  setImage(source: BoardImage | null): void;
  hasImage(): boolean;
  setView(k: ViewIndex): void;
  setHover(on: boolean): void;
  /** True while the board can be clicked (north wall in view). */
  active(): boolean;
  dispose(): void;
}

function basic(color: number): MeshBasicMaterial {
  return new MeshBasicMaterial({ color });
}

export function createWhiteboardLayer(parent: Object3D): WhiteboardLayer {
  const group = new Group();
  group.name = 'whiteboard-layer';
  const cx = (BOARD_FACE.x0 + BOARD_FACE.x1) / 2;
  const cy = (BOARD_FACE.y0 + BOARD_FACE.y1) / 2;

  const disposables: { dispose(): void }[] = [];
  function track<T extends { dispose(): void }>(item: T): T {
    disposables.push(item);
    return item;
  }

  // The face: carries the drawing texture.
  const faceMaterial = track(new MeshBasicMaterial({ color: 0xffffff }));
  const faceGeometry = track(new PlaneGeometry(BOARD_FACE_WIDTH, BOARD_FACE_HEIGHT));
  const face = new Mesh(faceGeometry, faceMaterial);
  face.name = 'whiteboard-face';
  face.position.set(cx, cy, BOARD_FACE.z);
  face.visible = false;
  // Clicks go to the hit plane below, so a screen or avatar in front still wins.
  face.raycast = () => undefined;
  group.add(face);

  // Click target: a hidden plane over the face, only live when the north wall
  // is in view (raycasting ignores `visible`, so the hit test is switched off).
  const hitGeometry = track(new PlaneGeometry(BOARD_FACE_WIDTH, BOARD_FACE_HEIGHT));
  const hitMaterial = track(new MeshBasicMaterial());
  const hit = new Mesh(hitGeometry, hitMaterial);
  hit.name = WHITEBOARD_HIT_NAME;
  // Never drawn (not even in the pixel pass normal pass); raycasting ignores it.
  hit.visible = false;
  hit.position.set(cx, cy, BOARD_FACE.z + 0.001);
  const meshRaycast = hit.raycast.bind(hit);
  let live = true;
  hit.raycast = (raycaster: Raycaster, intersects: Intersection[]) => {
    if (live) {
      meshRaycast(raycaster, intersects);
    }
  };
  group.add(hit);

  // Hover frame: four gold bars around the face.
  const hover = new Group();
  hover.name = 'whiteboard-hover';
  hover.position.set(cx, cy, BOARD_FACE.z - 0.0004);
  hover.visible = false;
  const hoverMaterial = track(basic(HOVER_COLOUR));
  hoverMaterial.userData.noGrade = true;
  const outerW = BOARD_FACE_WIDTH + HOVER_GROW * 2;
  const horizontal = track(new PlaneGeometry(outerW, HOVER_GROW));
  const vertical = track(new PlaneGeometry(HOVER_GROW, BOARD_FACE_HEIGHT));
  const bars: [PlaneGeometry, number, number][] = [
    [horizontal, 0, (BOARD_FACE_HEIGHT + HOVER_GROW) / 2],
    [horizontal, 0, -(BOARD_FACE_HEIGHT + HOVER_GROW) / 2],
    [vertical, (BOARD_FACE_WIDTH + HOVER_GROW) / 2, 0],
    [vertical, -(BOARD_FACE_WIDTH + HOVER_GROW) / 2, 0]
  ];
  for (const [geometry, x, y] of bars) {
    const bar = new Mesh(geometry, hoverMaterial);
    bar.position.set(x, y, 0);
    bar.raycast = () => undefined;
    hover.add(bar);
  }
  group.add(hover);

  parent.add(group);

  let texture: Texture | null = null;

  function setImage(source: BoardImage | null): void {
    const previous = texture;
    texture = null;
    if (source) {
      const next = new Texture(source);
      next.colorSpace = SRGBColorSpace;
      next.minFilter = LinearMipmapLinearFilter;
      next.magFilter = LinearFilter;
      next.anisotropy = 4;
      next.needsUpdate = true;
      texture = next;
    }
    faceMaterial.map = texture;
    faceMaterial.needsUpdate = true;
    syncFace();
    previous?.dispose();
  }

  /**
   * The drawing plane shows only with a drawing AND with the north wall full height. In the
   * views where that wall is a near wall the glb swaps it for a 12 cm stub; a plane left
   * visible there floats in mid-air over the people at the north desks.
   */
  function syncFace(): void {
    face.visible = texture !== null && live;
  }

  function setView(k: ViewIndex): void {
    live = boardVisibleInView(k);
    if (!live) {
      hover.visible = false;
    }
    syncFace();
  }

  function setHover(on: boolean): void {
    hover.visible = on && live;
  }

  function dispose(): void {
    texture?.dispose();
    texture = null;
    for (const item of disposables) {
      item.dispose();
    }
    parent.remove(group);
  }

  return {
    group,
    setImage,
    hasImage: () => texture !== null,
    setView,
    setHover,
    active: () => live,
    dispose
  };
}
