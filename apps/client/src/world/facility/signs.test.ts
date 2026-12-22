import {
  groundAt,
  groundHeight,
  OPENINGS,
  roomAt,
  ROOM_PLACES,
  type OpeningId,
  type RoomId,
} from '@deadair/shared';
import { Ray, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { en } from '../../i18n/en';
import { sq } from '../../i18n/sq';
import { obstacles } from '../../test/walkable';
import { facilityBuilding } from './building';
import { FIXTURES, lightPoint } from './fixtures';
import { SEE_THROUGH } from './kit';
import { placeCode, SIGNS, signText, type Sign } from './signs';

/** The lift has its own sign over the door, and nobody needs one on the way out of it. */
const openings = (Object.keys(OPENINGS) as OpeningId[]).filter((id) => id !== 'exit');
const roomOf = (sign: Sign): RoomId | null => {
  const [x, y, z] = sign.position;
  return roomAt({ x, y, z });
};

/** Which way a sign faces, and which way its text runs. */
const facing = ({ turn }: Sign) => new Vector3(Math.sin(turn), 0, Math.cos(turn));
const reading = ({ turn }: Sign) => new Vector3(Math.cos(turn), 0, -Math.sin(turn));
/** Points spread over a sign, just in front of it. */
const pointsOn = (sign: Sign): Vector3[] =>
  [-0.47, -0.24, 0, 0.24, 0.47].flatMap((u) =>
    [-0.42, 0, 0.42].map((v) =>
      new Vector3(...sign.position)
        .addScaledVector(reading(sign), u * sign.size[0])
        .addScaledVector(facing(sign), 0.005)
        .add(new Vector3(0, v * sign.size[1], 0)),
    ),
  );

/** Every triangle of the building that hides what is behind it. */
const triangles = (() => {
  const all: [Vector3, Vector3, Vector3][] = [];
  for (const { meshes } of facilityBuilding().rooms) {
    for (const [surface, geometry] of meshes) {
      if (SEE_THROUGH.has(surface)) continue;
      const p = geometry.getAttribute('position');
      const corner = (i: number) => new Vector3().fromBufferAttribute(p, i);
      for (let i = 0; i < p.count; i += 3) all.push([corner(i), corner(i + 1), corner(i + 2)]);
    }
  }
  return all;
})();

const blocked = obstacles();
/** The eyes of people who stand in front of a sign: on its floor, and wherever there is room. */
function readers(sign: Sign, distances: readonly number[] = [1.3, 2, 3, 4.4]): Vector3[] {
  const [x, y, z] = sign.position;
  const eyes: Vector3[] = [];
  for (const away of distances) {
    for (const aside of [-1, 0, 1]) {
      const at = new Vector3(x, 0, z)
        .addScaledVector(facing(sign), away)
        .addScaledVector(reading(sign), aside * away * 0.3);
      const ground = groundAt(at.x, at.z, y - 1.2);
      if (!ground) continue;
      const feet = groundHeight(ground, at.x, at.z);
      at.y = feet + 1.65;
      // A sign that hangs in a doorway is also read from the room in front of it.
      const seen = roomAt(at) === roomOf(sign) || (sign.hanging && aside === 0);
      if (seen && y - at.y < 2.2 && !blocked(at.x, at.z, feet)) eyes.push(at);
    }
  }
  // At the bottom of the ladder nobody gets further away than this.
  return eyes.length > 0 ? eyes : readers(sign, [0.45, 0.6]);
}

describe('the signs', () => {
  it.each(openings.flatMap((id) => OPENINGS[id].rooms.map((room) => [id, room] as const)))(
    'name the way through the opening %s, seen from %s',
    (id, room) => {
      const o = OPENINGS[id];
      const near = SIGNS.filter(
        (sign) =>
          roomOf(sign) === room &&
          Math.hypot(sign.position[0] - o.x, sign.position[2] - o.z) < 5.5 &&
          sign.to !== room,
      );
      expect(near.length).toBeGreaterThan(0);
    },
  );

  it('read "B2" and "Power, upper floor", in both languages', () => {
    expect(placeCode('switchroom')).toBe('B2');
    expect(signText({ to: 'switchroom' }, 'en')).toEqual({
      title: 'Switch room',
      place: 'Power, upper floor',
    });
    expect(signText({ to: 'switchroom' }, 'sq').place).toBe('Energjia, kati i sipërm');
    expect(placeCode('pump')).toBe('C1');
    expect(placeCode('control')).toBe('A1');
    expect(placeCode('hall')).toBeNull();
    for (const [key, text] of Object.entries(en)) {
      if (!key.startsWith('sign.') && !key.startsWith('screen.')) continue;
      expect(sq[key as keyof typeof sq], key).not.toBe('');
      expect(text, key).not.toBe('');
    }
  });

  it('point up and down only between floors', () => {
    for (const sign of SIGNS) {
      const from = roomOf(sign)!;
      if (sign.arrow === 'up') expect(ROOM_PLACES[sign.to].floor).toBe(2);
      if (sign.arrow === 'down') expect(ROOM_PLACES[sign.to].floor).toBe(1);
      if (sign.arrow === 'up' || sign.arrow === 'down') expect(sign.by, from).toBeDefined();
    }
  });

  it.each(SIGNS.map((sign, i) => [i, sign.to, roomOf(sign), sign] as const))(
    'can be read in full: sign %i to %s in %s',
    (_i, _to, _room, sign) => {
      const eyes = readers(sign);
      expect(eyes.length).toBeGreaterThan(2);
      const near = triangles.filter((t) =>
        t.some((corner) => corner.distanceTo(new Vector3(...sign.position)) < 7),
      );
      const ray = new Ray();
      const hit = new Vector3();
      for (const eye of eyes) {
        const hidden = pointsOn(sign).filter((point) => {
          const distance = eye.distanceTo(point);
          ray.origin.copy(eye);
          ray.direction.subVectors(point, eye).divideScalar(distance);
          return near.some(
            ([a, b, c]) =>
              ray.intersectTriangle(a, b, c, false, hit) && hit.distanceTo(eye) < distance,
          );
        });
        expect(
          hidden.length,
          `from ${eye
            .toArray()
            .map((v) => v.toFixed(1))
            .join()}`,
        ).toBe(0);
      }
    },
  );

  it('are not outshone by a lamp', () => {
    for (const [i, sign] of SIGNS.entries()) {
      for (const fixture of FIXTURES) {
        const lamp = new Vector3(...lightPoint(fixture));
        for (const point of pointsOn(sign)) {
          const way = lamp.clone().sub(point);
          const distance = way.length();
          const straight = way.divideScalar(distance).dot(facing(sign));
          if (straight <= 0 || distance > fixture.range) continue;
          const lux = (fixture.intensity * straight) / distance ** 2;
          const where = `sign ${i} at ${sign.position.join()}, lamp at ${fixture.position.join()}`;
          expect(lux, where).toBeLessThan(18);
          if (fixture.lens) expect(distance, where).toBeGreaterThan(0.7);
        }
      }
    }
  });

  it('hang free: not inside furniture and not over each other', () => {
    const boxes = facilityBuilding().colliders.filter((c) => !c.rotation?.some((a) => a !== 0));
    for (const [i, { position, turn, size }] of SIGNS.entries()) {
      const [x, y, z] = position;
      const alongX = Math.abs(Math.cos(turn)) > 0.5;
      const [hx, hz] = alongX ? [size[0] / 2, 0.01] : [0.01, size[0] / 2];
      for (const { position: at, half } of boxes) {
        const inside =
          Math.abs(at[0] - x) < half[0] + hx - 0.02 &&
          Math.abs(at[1] - y) < half[1] + size[1] / 2 - 0.02 &&
          Math.abs(at[2] - z) < half[2] + hz - 0.02;
        expect(inside, `sign ${i} at ${position.join()} in a box at ${at.join()}`).toBe(false);
      }
      for (const other of SIGNS.slice(i + 1)) {
        const [ox, oy, oz] = other.position;
        if (other.turn !== turn || Math.hypot(ox - x, oz - z) > 3) continue;
        expect(Math.abs(oy - y) > 0.5 || Math.hypot(ox - x, oz - z) > 2).toBe(true);
      }
    }
  });
});
