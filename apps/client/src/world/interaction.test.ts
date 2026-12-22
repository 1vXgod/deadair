import {
  DOCUMENT_SPOTS,
  DOOR_IDS,
  INTERACT_POINTS,
  SHUT_DOORS,
  UPPER_FLOOR,
  WORKER_SPOTS,
  type GameView,
  type Point3,
  type RoundSetup,
} from '@deadair/shared';
import { describe, expect, it } from 'vitest';
import { IDLE_VIEW } from './game-store';
import { formatClock } from './hud/clock';
import { findTarget, holdTarget } from './interaction';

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

const setup: RoundSetup = {
  start: 'manual',
  machine: { cables: ['red', 'blue', 'black', 'blue', 'white'], serial: '4815', temperature: 67 },
  wallSpot: 0,
  wall: Array.from({ length: 16 }, (_, i) => i),
  rows: [
    [0, 1, 10, 7],
    [2, 3, 8, 13],
    [4, 5, 11, 14],
  ],
  lockers: [],
  staff: [],
  worker: { spot: 0, name: 'E. KODRA', department: 'pumps' },
};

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

  it('has either the switches or the controls of the manual, and neither once it runs', () => {
    const [fuel, red] = [INTERACT_POINTS['generator.fuel'], INTERACT_POINTS['start.red']];
    const manual: GameView = { ...playing, fuse: 'installed', setup };
    const sheet: GameView = { ...manual, setup: { ...setup, start: 'sheet' } };
    const inFront = near(fuel, -1.4, 0.4);
    expect(aim(manual, inFront, fuel)?.label).toBe('machine.fuel');
    expect(aim(sheet, inFront, fuel)?.id).toMatch(/^generator\.(red|yellow|blue)$/);
    expect(aim(manual, near(red, -1.4), red)?.label).toBe('start.red');
    const cooling = INTERACT_POINTS['generator.cooling'];
    const eye = near(cooling, -1.4);
    expect(aim(manual, eye, cooling)?.label).toBe('machine.coolingOn');
    expect(aim({ ...manual, cooling: true }, eye, cooling)?.label).toBe('machine.coolingOff');
    expect(aim({ ...manual, generator: 'running' }, eye, cooling)).toBeNull();
  });

  it('tells the three grips of the valve wheel apart, and holds them', () => {
    const valve = INTERACT_POINTS['pump.valve'];
    const eye = near(valve, 0, -1.4);
    for (const id of ['pump.left', 'pump.valve', 'pump.right'] as const) {
      const target = aim(playing, eye, INTERACT_POINTS[id]);
      expect(target?.id).toBe(id);
      expect(holdTarget(target)).toBe(id);
    }
    const relays = INTERACT_POINTS.relays;
    const board = aim(playing, near(relays, 0, 1.4), relays);
    expect(board?.label).toBe('relays');
    expect(holdTarget(board)).toBeNull();
    expect(aim({ ...playing, pump: 'running' }, eye, valve)).toBeNull();
  });

  it('only helps the last one left with the lever', () => {
    const lever = INTERACT_POINTS['pump.lever'];
    const eye = near(lever, 0, -1.2);
    expect(aim(playing, eye, lever)?.label).toBe('pump.leverLocked');
    expect(aim({ ...playing, solo: true }, eye, lever)?.label).toBe('pump.lever');
  });

  it('knows when the computer has no power', () => {
    const desk = INTERACT_POINTS.computer;
    const eye = near(desk, 0, 1.2);
    expect(aim(playing, eye, desk)?.label).toBe('computer.off');
    const on: GameView = { ...playing, generator: 'running' };
    expect(aim(on, eye, desk)?.label).toBe('computer');
    expect(aim({ ...on, powerCut: true }, eye, desk)?.label).toBe('computer.off');
  });

  it('offers the medkit and the injured worker while they can be of use', () => {
    const spot = WORKER_SPOTS[0]!;
    const eye: Point3 = { x: spot.x + 1, y: spot.y + 1, z: spot.z };
    const view: GameView = { ...playing, setup };
    expect(aim(view, eye, spot)?.id).toBe('worker');
    for (const worker of ['saved', 'dead'] as const) {
      expect(aim({ ...view, worker }, eye, spot)).toBeNull();
    }
    const medkitPosition = { x: 5, y: 0.12, z: 4 };
    const dropped: GameView = { ...view, medkitPosition };
    expect(aim(dropped, near(medkitPosition, 1), medkitPosition)?.label).toBe('medkit.take');
    const used: GameView = { ...dropped, medkit: 'used' };
    expect(aim(used, near(medkitPosition, 1), medkitPosition)).toBeNull();
  });

  it('offers the bolt of the hatch only on the side of the shaft', () => {
    const hatch = INTERACT_POINTS['door.hatch'];
    const bolted: GameView = { ...playing, doors: { ...playing.doors, hatch: 'locked' } };
    expect(aim(bolted, near(hatch, 0, -1), hatch)?.label).toBe('hatch.open');
    expect(aim(bolted, near(hatch, 0, 1.3), hatch)?.label).toBe('hatch.bolted');
    expect(aim(playing, near(hatch, 0, 1.3), hatch)).toBeNull();
    // Outside it has a code lock instead, as long as it is shut.
    const lock = INTERACT_POINTS.keypad;
    expect(aim(bolted, near(lock, 0, 1.2), lock)?.label).toBe('keypad');
    expect(aim(playing, near(lock, 0, 1.2), lock)).toBeNull();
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
