import { Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  idleParams,
  idlePose,
  avatarKey,
  assembledPeopleEnabled,
  changedLookSlugs,
  lookTemplateKey,
  placeSeatedAvatar,
  scaleHeadNode,
  USE_ASSEMBLED_PEOPLE
} from './avatar';
import { demoLook } from '../characters/assemble.fixture';
import { SEAT_HEIGHT, buildRoomScene } from './scene';
import { roomSpec } from './spec';

const DEG = Math.PI / 180;

describe('avatar keys', () => {
  it('lowercases, strips accents and spaces', () => {
    expect(avatarKey('Lorenzo')).toBe('lorenzo');
    expect(avatarKey('VLADÌMIRO')).toBe('vladimiro');
    expect(avatarKey('De Sensi')).toBe('desensi');
    expect(avatarKey('Pontarelli')).toBe('pontarelli');
    expect(avatarKey('  Taha  ')).toBe('taha');
  });

  it('maps Francesco to the Ciz avatar', () => {
    expect(avatarKey('Francesco')).toBe('ciz');
    expect(avatarKey('Ciz')).toBe('ciz');
  });

  it('guests and unknown names use the guest avatar', () => {
    expect(avatarKey('Chiara', true)).toBe('guest');
    expect(avatarKey('Guest', true)).toBe('guest');
    expect(avatarKey('Unknown Person')).toBe('guest');
    expect(avatarKey('')).toBe('guest');
    expect(avatarKey(null)).toBe('guest');
  });
});

describe('avatar idle', () => {
  it('has deterministic parameters per key', () => {
    expect(idleParams('ciz')).toEqual(idleParams('ciz'));
    expect(idleParams('ciz')).not.toEqual(idleParams('matteo'));
    expect(idleParams('guest').headTurns).not.toEqual(
      idleParams('desensi').headTurns
    );
  });

  it('breathes on a 3-4 s period and turns the head every 4-9 s', () => {
    const params = idleParams('chiara');
    expect(params.breathPeriod).toBeGreaterThanOrEqual(3);
    expect(params.breathPeriod).toBeLessThanOrEqual(4);

    for (let index = 0; index < params.headTurns.length; index += 1) {
      const turn = params.headTurns[index];
      expect(Math.abs(turn.angle)).toBeLessThanOrEqual(8 * DEG + 1e-9);
      if (index > 0) {
        const gap = turn.at - params.headTurns[index - 1].at;
        expect(gap).toBeGreaterThanOrEqual(4 - 1e-9);
        expect(gap).toBeLessThanOrEqual(9 + 1e-9);
      }
    }
  });

  it('keeps the pose inside the stated amplitudes', () => {
    const params = idleParams('saverio');
    for (const seconds of [0, 1.3, 4.2, 17.5, 61]) {
      const pose = idlePose(params, seconds);
      expect(Math.abs(pose.torsoScaleY - 1)).toBeLessThanOrEqual(0.015 + 1e-9);
      expect(Math.abs(pose.headYaw)).toBeLessThanOrEqual(8 * DEG + 1e-9);
      expect(Math.abs(pose.armLX)).toBeLessThanOrEqual(params.typingAmount + 1e-9);
      expect(Math.abs(pose.armRX)).toBeLessThanOrEqual(params.typingAmount + 1e-9);
      expect(idlePose(params, seconds)).toEqual(pose);
    }
  });
});

describe('room head proportions', () => {
  it('scales the head node around the neck pivot only', () => {
    const person = new Object3D();
    const head = new Object3D();
    head.name = 'head';
    head.position.set(0, 0.62, 0);
    const torso = new Object3D();
    torso.name = 'torso';
    person.add(head, torso);

    expect(scaleHeadNode(person, 1.2)).toBe(head);
    expect(head.scale.x).toBeCloseTo(1.2);
    expect(head.scale.y).toBeCloseTo(1.2);
    expect(head.scale.z).toBeCloseTo(1.2);
    // The pivot stays at the neck, so chips and ghosting boxes still use the
    // head node position.
    expect(head.position.y).toBeCloseTo(0.62);
    expect(torso.scale.x).toBe(1);
  });

  it('keeps an authored head scale and ignores a missing head', () => {
    const person = new Object3D();
    const head = new Object3D();
    head.name = 'head';
    head.scale.setScalar(0.5);
    person.add(head);

    scaleHeadNode(person, 1.2);
    expect(head.scale.x).toBeCloseTo(0.6);
    expect(scaleHeadNode(new Object3D(), 1.2)).toBeNull();
  });
});

describe('seated avatar placement', () => {  const spec = roomSpec();
  const room = buildRoomScene(spec, {});

  it('uses the anchor cushion height when a theme provides one', () => {
    const avatar = new Object3D();
    placeSeatedAvatar(avatar, {
      position: new Vector3(1.2, 0, 2.4),
      facing: Math.PI,
      height: 0.48
    });
    expect(avatar.position.x).toBeCloseTo(1.2);
    expect(avatar.position.y).toBeCloseTo(0.48);
    expect(avatar.position.z).toBeCloseTo(2.4);
    expect(avatar.rotation.y).toBeCloseTo(Math.PI);
  });

  it('sits on the cushion facing its desk for seats 1, 3, 8 and 10', () => {
    for (const seatNumber of [1, 3, 8, 10]) {
      const seat = spec.seats.find((candidate) => candidate.number === seatNumber);
      expect(seat, `missing seat ${seatNumber}`).toBeDefined();
      const anchor = room.seatAnchor(seatNumber);

      const avatar = new Object3D();
      placeSeatedAvatar(avatar, anchor);

      expect(avatar.position.x).toBeCloseTo(seat!.x / 100);
      expect(avatar.position.y).toBeCloseTo(SEAT_HEIGHT);
      expect(avatar.position.z).toBeCloseTo(seat!.y / 100);

      const desk = spec.boxes.find(
        (box) => box.kind === 'desk' && box.id === `desk-${seat!.desk}`
      );
      expect(desk, `missing desk ${seat!.desk}`).toBeDefined();
      const toDesk = new Vector3(
        (desk!.x + desk!.w / 2) / 100 - seat!.x / 100,
        0,
        (desk!.y + desk!.d / 2) / 100 - seat!.y / 100
      ).normalize();
      const forward = new Vector3(0, 0, 1).applyAxisAngle(
        new Vector3(0, 1, 0),
        avatar.rotation.y
      );
      expect(forward.dot(toDesk)).toBeGreaterThan(0.9);
    }
  });
});

describe('CUSTOM-R1 assembler hand-off helpers', () => {
  it('always assembles the habbo people (T20): no switch, no query', () => {
    expect(USE_ASSEMBLED_PEOPLE).toBe(true);
    expect(assembledPeopleEnabled()).toBe(true);
  });

  it('caches a template by slug and drawn look, not by name or screen', () => {
    const look = demoLook();
    const key = lookTemplateKey(look);
    expect(key).toBe(`${look.id}:${lookTemplateKey(look).split(':')[1]}`);
    expect(lookTemplateKey({ ...look, name: 'Someone Else', screen: 'plot' })).toBe(key);
    expect(
      lookTemplateKey({
        ...look,
        wear: { ...look.wear, top: { id: 'tee-crew', colors: { main: '#000000' } } }
      })
    ).not.toBe(key);
  });

  it('lists only the slugs whose drawn person changed', () => {
    const a = demoLook();
    const b = demoLook({ id: 'other' });
    expect(changedLookSlugs({ demo: a }, { demo: a })).toEqual([]);
    expect(changedLookSlugs({ demo: a }, { demo: { ...a, screen: 'plot' } })).toEqual([]);
    expect(changedLookSlugs({ demo: a, other: b }, { demo: { ...a, name: 'Renamed' }, other: b })).toEqual([]);
    expect(
      changedLookSlugs(
        { demo: a, other: b },
        { demo: demoLook({ body: { ...a.body, height: 1.9 } }), other: b }
      )
    ).toEqual(['demo']);
    expect(changedLookSlugs({ demo: a }, {})).toEqual(['demo']);
    expect(changedLookSlugs({}, { other: b })).toEqual(['other']);
  });
});
