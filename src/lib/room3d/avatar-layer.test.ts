import {
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  Vector3
} from 'three';
import { describe, expect, it } from 'vitest';
import { coveredFraction, createAvatarLayer } from './avatar';
import type { AssembledCharacter } from '../characters/assemble';
import { demoLook } from '../characters/assemble.fixture';
import type { Look } from '../characters/types';
import type { RoomScene } from './scene';
import type { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { RoomTheme } from './theme';

function fakeRoom(): { room: RoomScene; monitor: Mesh } {
  const root = new Group();
  root.name = 'room';

  const monitor = new Mesh(
    new BoxGeometry(0.8, 0.5, 0.05),
    new MeshBasicMaterial({ color: 0x333333 })
  );
  monitor.name = 'monitor-1';
  monitor.position.set(0, 1, 1);
  root.add(monitor);

  const room: RoomScene = {
    root,
    setView: () => {},
    setSeatState: () => {},
    setOccupied: () => {},
    seatAnchor: () => ({ position: new Vector3(), facing: 0 }),
    dispose: () => {}
  };
  return { room, monitor };
}

function template(): Group {
  const person = new Group();
  person.name = 'person-francesco';
  const head = new Mesh(
    new BoxGeometry(0.24, 0.24, 0.24),
    new MeshBasicMaterial({ color: 0xd2a94c })
  );
  head.name = 'head';
  head.position.set(0, 0.62, 0);
  person.add(head);
  const torso = new Mesh(
    new BoxGeometry(0.4, 0.5, 0.2),
    new MeshBasicMaterial({ color: 0x263f35 })
  );
  torso.name = 'torso';
  torso.position.set(0, 0.25, 0);
  person.add(torso);
  return person;
}

function layer(theme: RoomTheme = 'habbo') {
  const { room, monitor } = fakeRoom();
  const loader = {
    loadAsync: async () => ({ scene: template() })
  } as unknown as GLTFLoader;
  const avatars = createAvatarLayer({
    room,
    theme,
    base: '/room3d/habbo/',
    loader,
    reducedMotion: true,
    requestFrame: () => {}
  });
  return { avatars, room, monitor };
}

describe('avatar layer visibility', () => {
  it('ghosts the monitor when it covers the head and restores it after', async () => {
    const { avatars, room, monitor } = layer();
    await avatars.sync(new Map([[1, { name: 'Francesco', isGuest: false, personId: 'p' }]]));
    expect(avatars.has(1)).toBe(true);

    const camera = new OrthographicCamera(-2, 2, 2, -2, 0.1, 100);
    camera.position.set(0, 0, 10);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    avatars.update(camera);
    const anchors = avatars.nameAnchors();
    expect(anchors).toHaveLength(1);
    expect(anchors[0].id).toBe('seat-1');
    expect(anchors[0].text).toBe('Francesco');
    expect(anchors[0].position.y).toBeGreaterThan(0.7);
    // The habbo room scales the head node 1.3x around its neck pivot.
    const head = room.root.getObjectByName('head');
    expect(head?.scale.x).toBeCloseTo(1.3);
    let material = monitor.material as MeshBasicMaterial;
    expect(material.transparent).toBe(true);
    expect(material.opacity).toBeCloseTo(0.35);

    monitor.position.z = -1;
    avatars.update(camera);
    material = monitor.material as MeshBasicMaterial;
    expect(material.transparent).toBe(false);
    expect(material.opacity).toBe(1);

    avatars.dispose();
  });

  it('ghosts a monitor that covers part of the face even when the head centre is clear of it', async () => {
    const { avatars, monitor } = layer();
    await avatars.sync(new Map([[1, { name: 'Francesco', isGuest: false, personId: 'p' }]]));
    const camera = new OrthographicCamera(-2, 2, 2, -2, 0.1, 100);
    camera.position.set(0, 0, 10);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    // The head box is about 0.31 m wide centred on x = 0. A 0.8 m monitor whose edge ends 0.05 m
    // right of the head centre hides ~ a third of it, but not the centre point.
    monitor.position.x = -0.4 - 0.05;
    avatars.update(camera);
    expect((monitor.material as MeshBasicMaterial).opacity).toBeCloseTo(0.35);

    // A monitor that only grazes the head edge stays solid.
    monitor.position.x = -0.4 - 0.15;
    avatars.update(camera);
    expect((monitor.material as MeshBasicMaterial).opacity).toBe(1);

    avatars.dispose();
  });

  it('leaves the monitor alone when no head is in the rectangle', async () => {
    const { avatars, monitor } = layer();
    await avatars.sync(new Map());
    const camera = new OrthographicCamera(-2, 2, 2, -2, 0.1, 100);
    camera.position.set(0, 0, 10);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    monitor.position.x = 1.6;

    avatars.update(camera);
    const material = monitor.material as MeshBasicMaterial;
    expect(material.transparent).toBe(false);
    expect(material.opacity).toBe(1);

    avatars.dispose();
  });
});

/** CUSTOM-R1: an assembled person tree without the glb machinery. */
function assembled(look: Look): AssembledCharacter {
  const root = template();
  root.name = `person-${look.id}`;
  const scene = new Group();
  scene.name = `character-${look.id}`;
  scene.add(root);
  return {
    scene,
    root,
    texture: null,
    atlas: null,
    tris: 1,
    missing: [],
    dispose: () => undefined
  } as unknown as AssembledCharacter;
}

function assembledLayer(
  looks: Record<string, Look>,
  calls: string[],
  disposed: string[]
) {
  const { room, monitor } = fakeRoom();
  const avatars = createAvatarLayer({
    room,
    theme: 'habbo',
    base: '/room3d/habbo/',
    loader: {} as GLTFLoader,
    reducedMotion: true,
    requestFrame: () => {},
    assembled: true,
    looks,
    assemblePerson: async (look) => {
      calls.push(look.id);
      const person = assembled(look);
      const baseDispose = person.dispose;
      person.dispose = () => {
        disposed.push(look.id);
        baseDispose();
      };
      return person;
    }
  });
  return { avatars, room, monitor };
}

describe('CUSTOM-R1 assembled hand-off', () => {
  it('assembles a person, keeps it while the look is unchanged, and rebuilds only on change', async () => {
    const look = demoLook();
    const calls: string[] = [];
    const disposed: string[] = [];
    const { avatars, room } = assembledLayer({ demo: look }, calls, disposed);
    const occupant = { name: look.name, isGuest: false, personId: look.id };

    await avatars.sync(new Map([[1, occupant]]));
    expect(calls).toEqual(['demo']);
    expect(avatars.has(1)).toBe(true);
    expect(avatars.seatKeys().get(1)).toBe('demo');
    // The assembled body goes through the same 1.3 head scale as a glb.
    expect(room.root.getObjectByName('head')?.scale.x).toBeCloseTo(1.3);

    await avatars.sync(new Map([[1, occupant]]));
    expect(calls).toEqual(['demo']);
    expect(disposed).toEqual([]);

    await avatars.setLooks({ demo: { ...look, screen: 'plot' } });
    expect(calls).toEqual(['demo']);
    expect(disposed).toEqual([]);

    await avatars.setLooks({ demo: { ...look, body: { ...look.body, height: 1.9 } } });
    expect(calls).toEqual(['demo', 'demo']);
    expect(disposed).toEqual(['demo']);

    avatars.dispose();
    expect(disposed).toEqual(['demo', 'demo']);
  });

  it('rebuilds only the seats whose look changed', async () => {
    const demo = demoLook();
    const other = demoLook({ id: 'other', name: 'Other Person' });
    const calls: string[] = [];
    const disposed: string[] = [];
    const { avatars } = assembledLayer({ demo, other }, calls, disposed);
    await avatars.sync(
      new Map([
        [1, { name: demo.name, isGuest: false, personId: demo.id }],
        [2, { name: other.name, isGuest: false, personId: other.id }]
      ])
    );
    expect(calls.sort()).toEqual(['demo', 'other']);

    await avatars.setLooks({
      demo: { ...demo, wear: { ...demo.wear, top: { id: 'tee-crew', colors: { main: '#000000' } } } },
      other
    });
    expect(calls.filter((id) => id === 'demo')).toHaveLength(2);
    expect(calls.filter((id) => id === 'other')).toHaveLength(1);
    expect(disposed).toEqual(['demo']);
    expect(avatars.has(1)).toBe(true);
    expect(avatars.has(2)).toBe(true);

    avatars.dispose();
  });

  it('keeps today’s glb path when the flag is off', async () => {
    const { room } = fakeRoom();
    const loaded: string[] = [];
    let assembledCalls = 0;
    const loader = {
      loadAsync: async (url: string) => {
        loaded.push(url);
        return { scene: template() };
      }
    } as unknown as GLTFLoader;
    const avatars = createAvatarLayer({
      room,
      theme: 'habbo',
      base: '/room3d/habbo/',
      loader,
      reducedMotion: true,
      requestFrame: () => {},
      assembled: false,
      looks: { demo: demoLook() },
      assemblePerson: async () => {
        assembledCalls += 1;
        return assembled(demoLook());
      }
    });
    await avatars.sync(new Map([[1, { name: 'Francesco', isGuest: false, personId: 'p' }]]));
    expect(loaded).toEqual(['/room3d/habbo/people/francesco.glb']);
    expect(assembledCalls).toBe(0);
    expect(avatars.seatKeys().get(1)).toBe('francesco');
    avatars.dispose();
  });
});

describe('coveredFraction', () => {
  const head = { minX: 0, maxX: 2, minY: 0, maxY: 2 };

  it('is 1 when fully covered, 0 when apart or the box is empty', () => {
    expect(coveredFraction(head, { minX: -1, maxX: 3, minY: -1, maxY: 3 })).toBe(1);
    expect(coveredFraction(head, { minX: 3, maxX: 4, minY: 0, maxY: 2 })).toBe(0);
    expect(coveredFraction({ minX: 1, maxX: 1, minY: 0, maxY: 2 }, head)).toBe(0);
  });

  it('is the share of the head area covered', () => {
    expect(coveredFraction(head, { minX: 1, maxX: 5, minY: -1, maxY: 3 })).toBeCloseTo(0.5);
    expect(coveredFraction(head, { minX: 1, maxX: 5, minY: 1, maxY: 3 })).toBeCloseTo(0.25);
  });
});
