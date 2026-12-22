/** The stand-ins for testing alone, in simulated time. */
import { PLAYER_CENTER_Y, ROOM_CAPACITY_DEFAULT, roomAt, UPPER_FLOOR } from '@deadair/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { Sim } from './sim.js';

let sim: Sim;
const bot = (i: number) => sim.crew.all[i]!;
beforeEach(() => {
  sim = new Sim(['a'], { minPlayers: 3 });
  sim.crew.add(1);
  sim.crew.add(1);
  expect(sim.round.start(sim.now)).toBeNull();
  sim.crew.gather('round', 1);
});

describe('bots', () => {
  it('count as players for the start of a round, up to a full room', () => {
    const other = new Sim(['a'], { minPlayers: 3 });
    expect(other.round.start(other.now)).toBe('tooFew');
    for (let i = 0; i < 12; i++) other.crew.add(1);
    expect(other.crew.all).toHaveLength(ROOM_CAPACITY_DEFAULT - 1);
    expect(other.crew.remove()).toBe(`bot-${ROOM_CAPACITY_DEFAULT - 1}`);
    expect(other.round.start(other.now)).toBeNull();
    expect(other.view.solo).toBe(false);
  });

  it('follow through doors and up the stairs, and stop close by', () => {
    sim.player('a').position = { x: 38.5, y: UPPER_FLOOR + PLAYER_CENTER_Y, z: 6 };
    sim.advance(45_000);
    for (const { position } of sim.crew.all) {
      expect(roomAt(position)).toBe('switchroom');
      expect(position.y).toBeCloseTo(UPPER_FLOOR + PLAYER_CENTER_Y);
    }
    // And all the way back down.
    sim.player('a').position = { x: 0, y: PLAYER_CENTER_Y, z: 7 };
    sim.advance(45_000);
    for (const { position } of sim.crew.all) expect(roomAt(position)).toBe('hall');
  });

  it('hold the switch while a player turns the wheel, and start the pumps together', () => {
    sim.restorePower();
    sim.crew.order('panel');
    sim.crew.order('wait');
    sim.crew.order('panel');
    sim.advance(60_000);
    expect(sim.crew.all.filter((b) => roomAt(b.position) === 'switchroom')).toHaveLength(1);
    sim.turnTo('a', sim.plan.pressure.low + 3);
    sim.hold('a', 'pump.valve');
    sim.advance(6000);
    expect(sim.view.pump).toBe('running');
  });

  it('work the wheel as well: one there, one upstairs', () => {
    sim.restorePower();
    sim.crew.order('panel');
    sim.crew.order('valve');
    const at = new Set<string | null>();
    for (let i = 0; i < 700 && sim.view.pump !== 'running'; i++) {
      sim.advance(100);
      if (sim.view.valveEngaged && sim.view.panelEngaged) {
        for (const b of sim.crew.all) at.add(roomAt(b.position));
      }
      if (sim.lines.includes('pumps.burst') || sim.lines.includes('pumps.stalled')) break;
    }
    expect(at).toEqual(new Set(['switchroom', 'pump']));
    // Nobody turned the wheel, so it can't have worked, and both let go until told again.
    expect(sim.view.pump).toBe('standby');
    sim.advance(5000);
    expect(sim.view).toMatchObject({ valveEngaged: false, panelEngaged: false });
    // Turning is an order too.
    const before = sim.round.pumps.pressure;
    sim.crew.order('right');
    sim.advance(2000);
    expect(sim.round.pumps.pressure).not.toBeCloseTo(before, 0);
  });

  it('go to the lift when it is open, and the round can be won with them', () => {
    sim.restorePower();
    sim.view.pump = 'running';
    sim.resetRelays();
    sim.use('a', 'exit.override');
    sim.player('a').position = { x: 0, y: PLAYER_CENTER_Y, z: -14.5 };
    sim.crew.order('lift');
    sim.advance(20_000);
    expect(sim.view.phase).toBe('won');
  });

  it('drop out of everything when they are removed', () => {
    sim.crew.order('valve');
    sim.advance(20_000);
    const id = bot(0).id;
    sim.crew.remove(id);
    expect(sim.crew.has(id)).toBe(false);
    sim.crew.order('follow');
    sim.advance(1000);
    expect(sim.crew.all).toHaveLength(1);
  });
});
