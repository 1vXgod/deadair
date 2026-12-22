import {
  DOCUMENT_SPOTS,
  DOOR_IDS,
  INTERACT_POINTS,
  SHUT_DOORS,
  UPPER_FLOOR,
  type GameView,
  type Point3,
} from '@deadair/shared';
import { describe, expect, it } from 'vitest';
import { IDLE_VIEW } from './game-store';
import { formatClock } from './hud/clock';
import { findTarget } from './interaction';

const playing: GameView = {
  ...IDLE_VIEW,
  phase: 'playing',
  doors: { ...SHUT_DOORS },
};
for (const id of DOOR_IDS) playing.doors[id] = 'open';

/** Looks from `eye` straight at `at`. */
function aim(view: GameView, eye: Point3, at: Point3, sessionId = 'me') {
  const d = { x: at.x - eye.x, y: at.y - eye.y, z: at.z - eye.z };
  const length = Math.hypot(d.x, d.y, d.z);
  return findTarget(view, sessionId, eye, {
    x: d.x / length,
    y: d.y / length,
    z: d.z / length,
  });
}
const near = (p: Point3, dx = 0, dz = 0): Point3 => ({ x: p.x + dx, y: p.y + 0.3, z: p.z + dz });

describe('findTarget', () => {
  const fuse = playing.fusePosition;

  it('finds what the crosshair is on, only within reach and in front', () => {
    expect(aim(playing, near(fuse, 0, -1.4), fuse)?.id).toBe('fuse');
    expect(aim(playing, near(fuse, 0, -3), fuse)).toBeNull();
    const eye = near(fuse, 0, -1.4);
    expect(findTarget(playing, 'me', eye, { x: 0, y: 0, z: -1 })).toBeNull();
  });

  it('offers the holder to fit the fuse and tells others it is missing', () => {
    const box = INTERACT_POINTS['generator.fuse'];
    const view: GameView = { ...playing, fuse: 'carried', fuseHolder: 'me' };
    const eye = near(box, -1);
    expect(aim(view, eye, box)?.label).toBe('fuse.install');
    expect(aim(view, eye, box, 'someone else')?.label).toBe('fuse.missing');
    expect(aim({ ...view, fuse: 'installed' }, eye, box)?.id).not.toBe('generator.fuse');
  });

  it('labels doors by their state', () => {
    const door = INTERACT_POINTS['door.control'];
    const label = (status: GameView['doors']['control']) =>
      aim({ ...playing, doors: { ...playing.doors, control: status } }, near(door, 1.5), door)
        ?.label;
    expect(label('closed')).toBe('door.open');
    expect(label('open')).toBe('door.close');
    expect(label('locked')).toBe('door.locked');
  });

  it('does not reach through a shut door', () => {
    const door = INTERACT_POINTS['door.generator'];
    const behind: Point3 = { x: door.x + 0.9, y: door.y, z: door.z };
    const view: GameView = { ...playing, fusePosition: behind };
    const eye: Point3 = { x: door.x - 0.9, y: door.y, z: door.z };
    expect(aim(view, eye, behind)?.id).toBe('fuse');
    const shut: GameView = { ...view, doors: { ...view.doors, generator: 'closed' } };
    expect(aim(shut, eye, behind)?.id).toBe('door.generator');
  });

  it('finds the doors upstairs, but nothing through the floor or a wall', () => {
    const office = INTERACT_POINTS['door.office'];
    const view: GameView = { ...playing, doors: { ...playing.doors, office: 'closed' } };
    expect(aim(view, near(office, 0, -1.5), office)?.label).toBe('door.open');
    // From the generator hall below, right under it.
    expect(aim(view, { x: office.x, y: office.y - 2, z: office.z - 0.8 }, office)).toBeNull();
    // The sheet on the office wall, from the gallery on the other side of that wall.
    const spot = DOCUMENT_SPOTS.findIndex((p) => p.room === 'office');
    const sheet = DOCUMENT_SPOTS[spot]!;
    const reading: GameView = { ...playing, documentSpot: spot };
    expect(aim(reading, near(sheet, 0, 1.2), sheet)?.id).toBe('document');
    expect(aim(reading, near(sheet, 0, -1.2), sheet)).toBeNull();
    // Something on the grate can't be picked up from below.
    const dropped: Point3 = { x: 20.4, y: UPPER_FLOOR + 0.12, z: 2 };
    const loose: GameView = { ...playing, fusePosition: dropped };
    expect(aim(loose, { x: 20.4, y: UPPER_FLOOR + 1.6, z: 3 }, dropped)?.id).toBe('fuse');
    expect(aim(loose, { x: 20.4, y: UPPER_FLOOR - 1.5, z: 2.4 }, dropped)).toBeNull();
  });

  it('offers the bolt of the hatch only on the side of the shaft', () => {
    const hatch = INTERACT_POINTS['door.hatch'];
    const bolted: GameView = { ...playing, doors: { ...playing.doors, hatch: 'locked' } };
    expect(aim(bolted, near(hatch, 0, -1), hatch)?.label).toBe('hatch.open');
    expect(aim(bolted, near(hatch, 0, 1.3), hatch)?.label).toBe('hatch.bolted');
    expect(aim(playing, near(hatch, 0, 1.3), hatch)).toBeNull();
  });
});

it('formats the clock', () => {
  expect([360, 61, 9.6, 0, -3].map(formatClock)).toEqual([
    '06:00',
    '01:01',
    '00:10',
    '00:00',
    '00:00',
  ]);
});
