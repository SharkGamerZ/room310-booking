/**
 * The still-picture stage of the sprite art: the habbo room at the wall display's fixed view (view 0,
 * 646 x 560 CSS px) drawn one still at a time (the empty room at an hour, one seated person, one walker in an
 * exact pose). Two callers share it:
 *
 *   - scripts/tv-pi/render.ts, driven from scripts/tv-pi/build-art.mjs (`npm run tv-pi:art`), draws the pre-rendered
 *     people of public/tv-pi in headless Thorium;
 *   - src/lib/tvbake/bake.ts draws the look a visitor's site shows, in the visitor's own browser, so the office
 *     screen (no WebGL) can show exactly that look.
 *
 * It is the code that used to sit in scripts/tv-pi/render.ts, moved here unchanged in behaviour. This file is
 * lazy: nothing in the entry chunk imports it.
 */
import type { OrthographicCamera, Scene } from 'three';
import { Vector3 } from 'three';
import type { Occupant } from '../occupancy';
import { mountRoom, type RoomHandle } from '../room3d/index';
import { createVisitorLayer, type VisitorLayer } from '../room3d/visitor-layer';
import { idleParams, type AvatarLooks } from '../room3d/avatar';
import { WALK_SPEED } from '../room3d/walk';
import type { VisitPose } from '../room3d/walk';
import type { Look } from '../characters/types';

export const STAGE_WIDTH = 646;
export const STAGE_HEIGHT = 560;

/** The idle pose of one frame (rest when omitted) and the second of the live screens (0 when omitted). */
export interface SeatedFrame {
  torsoScaleY?: number;
  headYaw?: number;
  armLX?: number;
  armRX?: number;
  screenSeconds?: number;
}

export interface WalkerSpec {
  key: string;
  /** The look to draw (the baker's); the repo default of `key` when omitted. */
  look?: Look;
  x: number;
  z: number;
  yaw: number;
  /** Walk cycle phase in radians; null stands (legs together). */
  phase: number | null;
  /** true: the talking gesture is up. */
  gesture?: boolean;
}

export interface StageOptions {
  canvas: HTMLCanvasElement;
  /** The device pixel ratio of the art: 2 makes every picture 1292 x 1120. */
  pixelRatio: number;
  /** Looks the people are drawn from (the site's effective looks); the repo defaults when omitted. */
  looks?: AvatarLooks;
  /** Keep the drawing buffer so the canvas can be copied (the baker; the build reads screenshots instead). */
  preserveDrawingBuffer?: boolean;
}

export interface Stage {
  readonly room: RoomHandle;
  readonly visitors: VisitorLayer;
  scene(): Scene;
  /** The last camera a render used: the fixed view everything is measured against. */
  camera(): OrthographicCamera | null;
  setDate(date: string): void;
  /** The empty room at an hour. */
  bg(hour: number): Promise<void>;
  seated(occupant: Occupant, seat: number, hour: number, frame?: SeatedFrame): Promise<void>;
  /** Same person, another idle pose and/or second of the live screens (no new avatar: much faster). */
  repose(frame: SeatedFrame): Promise<void>;
  walker(spec: WalkerSpec): Promise<void>;
  /** Where a world point lands in the canvas, CSS pixels (the camera of the last render). */
  project(x: number, y: number, z: number): [number, number] | null;
  /** Wait until the room has drawn what was asked of it. */
  settle(): Promise<void>;
  dispose(): void;
}

const frames = (count = 3): Promise<void> =>
  new Promise((resolve) => {
    const step = (left: number): void => {
      if (left <= 0) resolve();
      else requestAnimationFrame(() => step(left - 1));
    };
    step(count);
  });

const settle = async (): Promise<void> => {
  await frames(3);
  await new Promise((resolve) => setTimeout(resolve, 120));
  await frames(2);
};

function heldPose(frame: SeatedFrame): { torsoScaleY: number; headYaw: number; armLX: number; armRX: number } {
  return { torsoScaleY: frame.torsoScaleY ?? 1, headYaw: frame.headYaw ?? 0, armLX: frame.armLX ?? 0, armRX: frame.armRX ?? 0 };
}

export async function createStage(options: StageOptions): Promise<Stage> {
  let scene: Scene | null = null;
  let camera: OrthographicCamera | null = null;
  let visitorLayer: VisitorLayer | null = null;
  let walkerSerial = 0;

  const room = await mountRoom(options.canvas, {
    theme: 'habbo',
    view: 0,
    zoom: 1,
    // The art pixel stays 2 device px: at ratio 2 the room is drawn on a grid twice as fine.
    maxPixelRatio: options.pixelRatio,
    pixelRatio: options.pixelRatio,
    preserveDrawingBuffer: options.preserveDrawingBuffer,
    controlReservePx: 0,
    reducedMotion: true,
    ...(options.looks ? { assembled: true, looks: options.looks } : {}),
    extras: (context) => {
      scene = context.scene;
      // The last camera a render used: the fixed view everything is measured against.
      context.scene.onBeforeRender = (_renderer, _scene, used) => {
        camera = used as OrthographicCamera;
      };
      visitorLayer = createVisitorLayer(context);
      return visitorLayer;
    }
  });
  const visitors = visitorLayer as unknown as VisitorLayer;
  if (!visitors || !scene) throw new Error('room extras did not start');

  const project = (x: number, y: number, z: number): [number, number] | null => {
    if (!camera) return null;
    const point = new Vector3(x, y, z).project(camera);
    return [((point.x + 1) / 2) * STAGE_WIDTH, ((1 - point.y) / 2) * STAGE_HEIGHT];
  };

  return {
    room,
    visitors,
    scene: () => scene as Scene,
    camera: () => camera,
    setDate: (date) => room.setDate(date),
    settle,
    project,

    async bg(hour) {
      visitors.clear();
      room.setHour(hour);
      await room.setOccupants(new Map());
      await settle();
    },

    async seated(occupant, seat, hour, frame = {}) {
      visitors.clear();
      room.setHour(hour);
      await room.setOccupants(new Map([[seat, occupant]]));
      room.holdPose(heldPose(frame), frame.screenSeconds ?? 0);
      await settle();
    },

    async repose(frame) {
      room.holdPose(heldPose(frame), frame.screenSeconds ?? 0);
      await settle();
    },

    async walker(spec) {
      visitors.clear();
      const id = `art-${walkerSerial++}`;
      const plan = {
        pathIn: [
          { x: spec.x, z: spec.z },
          { x: spec.x, z: spec.z }
        ],
        pathOut: [],
        look: { x: spec.x, z: spec.z + 1 },
        stay: 1e6,
        speed: WALK_SPEED
      };
      const started = await visitors.start({ id, key: spec.key, look: spec.look, name: spec.key, plan });
      if (!started) throw new Error(`no standing person for ${spec.key}`);
      const walking = spec.phase !== null;
      const typing = idleParams(`${spec.key}-visit`).typingPhase;
      const pose: VisitPose = {
        state: walking ? 'walking-in' : 'standing',
        x: spec.x,
        z: spec.z,
        yaw: spec.yaw,
        walking,
        phase: spec.phase ?? 0,
        scale: 1,
        // Inside the first 2.2 s of the 6 s cycle the right hand is up: aim for the middle.
        standFor: spec.gesture ? (((1.1 - typing) % 6) + 6) % 6 : (((4.2 - typing) % 6) + 6) % 6
      };
      visitors.hold(id, pose, 0);
      await settle();
    },

    dispose() {
      visitors.clear();
      room.dispose();
    }
  };
}
