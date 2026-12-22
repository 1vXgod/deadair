import {
  DOCUMENT_SPOTS,
  DOOR_AUTO_CLOSE_MS,
  DOOR_LOCKDOWN_MS,
  DOORS,
  EXIT_ZONE,
  FLASHLIGHT,
  FUSE_SPOTS,
  GENERATOR_START_MS,
  GENERATOR_TRIP_MS,
  INTERACT_POINTS,
  LOWER_FLOOR,
  PLAYER_CENTER_Y,
  PUMP_WINDOW_MS,
  RADIO,
  roomAt,
  ROOMS,
  SEQUENCE_LENGTH,
  spawnCenter,
  SPAWN_POINTS,
  STATION_SPOTS,
  SWITCH_COLORS,
  UPPER_FLOOR,
  walkingDistance,
  WATER_START,
  type Announcement,
  type InteractableId,
  type Notice,
  type Point3,
  type SwitchColor,
  type WorldEffect,
} from '@deadair/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { facilityMoveError, FacilityRound, type RoundPlayer } from '../src/game/round.js';
import { stationSets } from '../src/game/stations.js';

/** Deterministic random numbers (mulberry32). */
function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Sim {
  readonly players: RoundPlayer[] = [];
  readonly lines: Announcement[] = [];
  readonly effects: WorldEffect[] = [];
  readonly notices: [string, Notice][] = [];
  readonly documents: [string, SwitchColor[]][] = [];
  readonly round: FacilityRound;
  now = 1_000_000;

  constructor(names: string[], seed = 1) {
    for (const [i, id] of names.entries()) {
      this.players.push({
        id,
        userId: `user-${id}`,
        position: spawnCenter(i),
        connected: true,
      });
    }
    this.round = new FacilityRound({
      players: () => this.players,
      random: seeded(seed),
      events: {
        announce: (line) => this.lines.push(line),
        effect: (effect) => this.effects.push(effect),
        notice: (id, notice) => this.notices.push([id, notice]),
        document: (id, sequence) => this.documents.push([id, sequence]),
      },
    });
  }

  get view() {
    return this.round.view;
  }
  player(id: string) {
    return this.players.find((p) => p.id === id)!;
  }
  advance(ms: number, step = 100) {
    for (let t = 0; t < ms; t += step) {
      this.now += step;
      this.round.tick(this.now);
    }
  }
  where(target: InteractableId): Point3 {
    switch (target) {
      case 'fuse':
        return this.view.fusePosition;
      case 'document':
        return DOCUMENT_SPOTS[this.view.documentSpot]!;
      default:
        return INTERACT_POINTS[target];
    }
  }
  /** Stands the player next to the target (on its floor) and presses E. */
  use(id: string, target: InteractableId) {
    const p = this.where(target);
    this.player(id).position = { x: p.x, y: p.y - 0.4, z: p.z };
    this.now += 200;
    return this.round.interact(id, target, this.now);
  }
  noticesOf(id: string) {
    return this.notices.filter(([who]) => who === id).map(([, n]) => n);
  }
  restorePower(id = 'a') {
    this.use(id, 'fuse');
    this.use(id, 'generator.fuse');
    for (const c of this.round.secretSequence) this.use(id, `generator.${c}`);
    this.advance(GENERATOR_START_MS + 100);
  }
  wrongSequence(): SwitchColor[] {
    const right = this.round.secretSequence;
    const last = SWITCH_COLORS.find((c) => c !== right.at(-1))!;
    return [...right.slice(0, -1), last];
  }
}

/** The middle of a body whose feet are at (x, y, z). */
const body = (x: number, y: number, z: number): Point3 => ({ x, y: y + PLAYER_CENTER_Y, z });

let sim: Sim;
beforeEach(() => {
  sim = new Sim(['a', 'b']);
  sim.round.start(sim.now);
});

describe('layout', () => {
  it('puts every spawn, fuse and document inside the building, never in the generator room', () => {
    for (const p of SPAWN_POINTS) expect(roomAt(p)).toBe('hall');
    for (const p of [...FUSE_SPOTS, ...DOCUMENT_SPOTS]) expect(roomAt(p)).toBe(p.room);
    expect([...FUSE_SPOTS, ...DOCUMENT_SPOTS].some((s) => s.room === 'generator')).toBe(false);
  });
});

describe('fuse', () => {
  it('can be picked up only once: the second player is told it is taken', () => {
    expect(sim.use('a', 'fuse')).toBe(true);
    expect(sim.view).toMatchObject({ fuse: 'carried', fuseHolder: 'a' });
    sim.use('b', 'fuse');
    expect(sim.view.fuseHolder).toBe('a');
    expect(sim.noticesOf('b')).toEqual(['fuse.taken']);
    expect(sim.effects.filter((e) => e.kind === 'fuse.pickup')).toHaveLength(1);
  });

  it('is out of reach from across the building', () => {
    sim.player('a').position = { x: 30, y: PLAYER_CENTER_Y, z: 5 };
    expect(sim.round.interact('a', 'fuse', sim.now + 500)).toBe(false);
    expect(sim.view.fuse).toBe('world');
  });

  it('lands on the floor where the carrier drops it or disconnects', () => {
    sim.use('a', 'fuse');
    sim.player('a').position = { x: 2, y: PLAYER_CENTER_Y, z: 3 };
    sim.round.release('a');
    expect(sim.view).toMatchObject({ fuse: 'world', fuseHolder: '' });
    expect(sim.view.fusePosition).toMatchObject({ x: 2, z: 3 });
    expect(sim.use('b', 'fuse')).toBe(true);
    expect(sim.view.fuseHolder).toBe('b');
  });

  it('can be dropped over the railing to someone below, and everyone hears how far it fell', () => {
    sim.use('a', 'fuse');
    const a = sim.player('a');
    a.position = body(21.2, UPPER_FLOOR, 0);
    a.facing = -Math.PI / 2; // back to the railing
    sim.round.drop('a');
    expect(sim.view.fusePosition.y).toBeCloseTo(UPPER_FLOOR + 0.12);
    expect(sim.effects.at(-1)).toEqual({ kind: 'fuse.drop', by: 'a', metres: 0 });
    sim.now += 500;
    expect(sim.round.interact('a', 'fuse', sim.now)).toBe(true);
    a.facing = Math.PI / 2;
    sim.round.drop('a');
    expect(sim.view.fusePosition.y).toBeCloseTo(0.12);
    expect(sim.view.fusePosition.x).toBeGreaterThan(21.6);
    const effect = sim.effects.at(-1)!;
    expect(effect.kind === 'fuse.drop' && effect.metres).toBeCloseTo(UPPER_FLOOR - 0.12);
    // Out of reach from up here, but not for whoever stands below.
    expect(sim.round.interact('a', 'fuse', sim.now + 500)).toBe(false);
    sim.player('b').position = body(21.5, 0, 1);
    expect(sim.round.interact('b', 'fuse', sim.now + 500)).toBe(true);
  });

  it('can only be installed by the player carrying it', () => {
    sim.use('a', 'fuse');
    sim.use('b', 'generator.fuse');
    expect(sim.noticesOf('b')).toEqual(['generator.notCarrying']);
    expect(sim.view.generator).toBe('noFuse');
    sim.use('a', 'generator.fuse');
    expect(sim.view).toMatchObject({ generator: 'ready', fuse: 'installed' });
  });
});

describe('generator', () => {
  it('does nothing without a fuse', () => {
    sim.use('a', 'generator.red');
    expect(sim.noticesOf('a')).toEqual(['generator.needsFuse']);
    expect(sim.view.generatorProgress).toBe(0);
  });

  it('shows the sequence only to the player at the document', () => {
    sim.use('b', 'document');
    expect(sim.documents).toEqual([['b', [...sim.round.secretSequence]]]);
    expect(sim.round.secretSequence).toHaveLength(SEQUENCE_LENGTH);
    expect(JSON.stringify(sim.view)).not.toContain('sequence');
    sim.player('b').position = { x: 30, y: PLAYER_CENTER_Y, z: 5 };
    expect(sim.round.interact('b', 'document', sim.now + 500)).toBe(false);
  });

  it('starts with the right sequence and restores power after spinning up', () => {
    sim.use('a', 'fuse');
    sim.use('a', 'generator.fuse');
    for (const c of sim.round.secretSequence) sim.use('a', `generator.${c}`);
    expect(sim.view.generator).toBe('starting');
    expect(sim.view.pump).toBe('noPower');
    sim.advance(GENERATOR_START_MS + 100);
    expect(sim.view).toMatchObject({ generator: 'running', pump: 'standby' });
    expect(sim.lines).toContain('power.restored');
  });

  it('trips on a wrong sequence only once it is complete, locks out and surges the flood', () => {
    sim.use('a', 'fuse');
    sim.use('a', 'generator.fuse');
    const before = sim.view.water;
    const wrong = sim.wrongSequence();
    for (const [i, c] of wrong.entries()) {
      expect(sim.view.generator).toBe('ready');
      expect(sim.view.generatorProgress).toBe(i);
      sim.use('a', `generator.${c}`);
    }
    expect(sim.view).toMatchObject({ generator: 'tripped', generatorProgress: 0 });
    expect(sim.view.water).toBeGreaterThan(before);
    sim.use('a', 'generator.red');
    expect(sim.noticesOf('a')).toContain('generator.locked');
    sim.advance(GENERATOR_TRIP_MS + 100);
    expect(sim.view.generator).toBe('ready');
  });

  it('ignores duplicate presses inside the cooldown', () => {
    sim.use('a', 'fuse');
    sim.use('a', 'generator.fuse');
    sim.use('a', 'generator.red');
    expect(sim.round.interact('a', 'generator.red', sim.now + 20)).toBe(false);
    expect(sim.view.generatorProgress).toBe(1);
  });
});

describe('pump', () => {
  it('needs power first', () => {
    sim.use('a', 'pump.valve');
    expect(sim.noticesOf('a')).toEqual(['pump.noPower']);
    expect(sim.view.valveEngaged).toBe(false);
  });

  it('starts when two different players act within the window, then drains the water', () => {
    sim.restorePower();
    sim.use('a', 'pump.valve');
    expect(sim.view).toMatchObject({ valveEngaged: true, pump: 'standby' });
    sim.advance(PUMP_WINDOW_MS - 1500);
    sim.use('b', 'pump.panel');
    expect(sim.view).toMatchObject({ pump: 'running', exit: 'ready' });
    const level = sim.view.water;
    sim.advance(3000);
    expect(sim.view.water).toBeLessThan(level);
    sim.advance(60_000);
    expect(sim.view.water).toBe(0);
  });

  it('does not start when the second player is too late', () => {
    sim.restorePower();
    sim.use('a', 'pump.valve');
    sim.advance(PUMP_WINDOW_MS + 200);
    expect(sim.view.valveEngaged).toBe(false);
    sim.use('b', 'pump.panel');
    expect(sim.view.pump).toBe('standby');
  });

  it('refuses one player doing both while a team mate is connected, but allows it alone', () => {
    sim.restorePower();
    sim.use('a', 'pump.valve');
    sim.use('a', 'pump.panel');
    expect(sim.view.pump).toBe('standby');
    sim.player('b').connected = false;
    sim.use('a', 'pump.valve');
    sim.use('a', 'pump.panel');
    expect(sim.view.pump).toBe('running');
  });
});

describe('exit', () => {
  const out = { x: 0, y: PLAYER_CENTER_Y, z: (EXIT_ZONE.minZ + EXIT_ZONE.maxZ) / 2 };

  function openExit() {
    sim.restorePower();
    sim.use('a', 'pump.valve');
    sim.use('b', 'pump.panel');
    sim.use('a', 'exit.override');
  }

  it('stays locked until power and pumps are back', () => {
    sim.use('a', 'exit.override');
    expect(sim.noticesOf('a')).toEqual(['exit.systemsOffline']);
    sim.restorePower();
    sim.use('a', 'exit.override');
    expect(sim.view.exit).toBe('locked');
    sim.use('a', 'pump.valve');
    sim.use('b', 'pump.panel');
    expect(sim.view.exit).toBe('ready');
    sim.use('a', 'exit.override');
    expect(sim.view.exit).toBe('open');
  });

  it('wins as soon as every connected player is in the lift', () => {
    openExit();
    sim.player('a').position = { ...out };
    sim.advance(300);
    expect(sim.view.phase).toBe('playing');
    sim.player('b').position = { ...out };
    sim.advance(100);
    expect(sim.view.phase).toBe('won');
    expect(sim.view.duration).toBeGreaterThan(0);
    expect(sim.lines.at(-1)).toBe('round.won');
  });

  it('does not count players in the lift area while the exit is locked', () => {
    for (const p of sim.players) p.position = { ...out };
    sim.advance(1000);
    expect(sim.view.phase).toBe('playing');
  });

  it('at time zero, half the team out is a win and nobody out is a loss', () => {
    openExit();
    sim.player('a').position = { ...out };
    sim.advance(360_000, 500);
    expect(sim.view.phase).toBe('won');

    const late = new Sim(['a', 'b', 'c']);
    late.round.start(late.now);
    late.advance(360_500, 500);
    expect(late.view).toMatchObject({ phase: 'lost', lossReason: 'time', timeLeft: 0 });
  });
});

describe('time and flood', () => {
  it('counts down in whole seconds from the configured length', () => {
    sim.advance(1000);
    expect(sim.view.timeLeft).toBe(359);
    expect(sim.round.setRoundSeconds(480)).toBe(false); // not during a round
  });

  it('floods over time and loses when the facility is under water', () => {
    sim.advance(10_000);
    expect(sim.view.water).toBeGreaterThan(WATER_START);
    sim.use('a', 'fuse');
    sim.use('a', 'generator.fuse');
    for (let i = 0; i < 20 && sim.view.phase === 'playing'; i++) {
      for (const c of sim.wrongSequence()) sim.use('a', `generator.${c}`);
      sim.advance(GENERATOR_TRIP_MS + 200);
    }
    expect(sim.view).toMatchObject({ phase: 'lost', lossReason: 'flood' });
    expect(sim.lines).toContain('flood.90');
  });

  it('warns once per threshold', () => {
    sim.advance(359_000, 500);
    expect(sim.lines.filter((l) => l === 'time.60')).toHaveLength(1);
    expect(sim.lines.filter((l) => l === 'flood.50')).toHaveLength(1);
  });
});

describe('doors', () => {
  it('open on use, stop movement when shut, and close by themselves once clear', () => {
    const west = { x: DOORS.generator.x - 1, y: PLAYER_CENTER_Y, z: 0 };
    const east = { ...west, x: DOORS.generator.x + 1 };
    expect(facilityMoveError(sim.round, west, east)).toBe('blocked');
    sim.use('a', 'door.generator');
    expect(sim.view.doors.generator).toBe('open');
    expect(facilityMoveError(sim.round, west, east)).toBeNull();
    sim.player('a').position = west;
    sim.advance(DOOR_AUTO_CLOSE_MS + 200);
    expect(sim.view.doors.generator).toBe('open'); // never closes on somebody
    sim.player('a').position = spawnCenter(0);
    sim.advance(200);
    expect(sim.view.doors.generator).toBe('closed');
  });

  it('keep players from walking out through the locked exit or the walls', () => {
    const hall = { x: 0, y: PLAYER_CENTER_Y, z: -9 };
    expect(facilityMoveError(sim.round, hall, { ...hall, z: -11 })).toBe('blocked');
    expect(facilityMoveError(sim.round, hall, { ...hall, x: 15, z: -9 })).toBe('out_of_bounds');
  });

  it('are not held open by someone on another floor', () => {
    sim.use('a', 'door.generator');
    sim.player('a').position = body(19.6, UPPER_FLOOR, 0); // right above it, on the gallery
    sim.advance(DOOR_AUTO_CLOSE_MS + 200);
    expect(sim.view.doors.generator).toBe('closed');
  });

  it('the hatch opens only from inside the shaft, and then stays open', () => {
    const { x, z } = DOORS.hatch;
    const shaft = body(x, LOWER_FLOOR, z - 0.8);
    const office = body(x, LOWER_FLOOR, z + 0.8);
    expect(sim.view.doors.hatch).toBe('locked');
    expect(facilityMoveError(sim.round, office, shaft)).toBe('blocked');
    sim.player('a').position = office;
    expect(sim.round.interact('a', 'door.hatch', (sim.now += 500))).toBe(true);
    expect(sim.view.doors.hatch).toBe('locked');
    expect(sim.noticesOf('a')).toEqual(['hatch.bolted']);
    sim.player('b').position = shaft;
    sim.round.interact('b', 'door.hatch', (sim.now += 500));
    expect(sim.view.doors.hatch).toBe('open');
    expect(facilityMoveError(sim.round, office, shaft)).toBeNull();
    for (const p of sim.players) p.position = spawnCenter(0);
    sim.advance(DOOR_AUTO_CLOSE_MS * 3);
    sim.round.interact('b', 'door.hatch', sim.now);
    expect(sim.view.doors.hatch).toBe('open');
  });

  it('cannot be reached through: nothing behind a shut door can be used', () => {
    sim.round.view.fusePosition = { x: 19.8, y: 1, z: 0 };
    sim.player('a').position = { x: 18.2, y: PLAYER_CENTER_Y, z: 0 };
    expect(sim.round.interact('a', 'fuse', sim.now + 500)).toBe(false);
  });
});

describe('two floors', () => {
  const error = (from: Point3, to: Point3, heavy = false) =>
    facilityMoveError(sim.round, from, to, heavy);

  it('are joined by the stairs, the open middle of the hall and the ladder, and nothing else', () => {
    // Up the first flight and round the landing.
    expect(error(body(34.6, 0, -6.5), body(35.4, 0, -6.5))).toBeNull();
    expect(error(body(37, 0, -6.5), body(38, 0.5, -6.5))).toBeNull();
    expect(error(body(35.4, UPPER_FLOOR, -3.5), body(34.6, UPPER_FLOOR, -3.5))).toBeNull();
    // Over the railing, but not through the grate or a ceiling.
    expect(error(body(22, 4.6, 0), body(22, 3.9, 0))).toBeNull();
    expect(error(body(20, 4.6, 0), body(20, 3.9, 0))).toBe('blocked');
    expect(error(body(27, 4.6, 14), body(27, 3.9, 14))).toBe('out_of_bounds');
    // Through the wall from the hall below into the stairwell.
    expect(error(body(34.6, 0, -4), body(35.4, 0, -4))).not.toBeNull();
    // Down the shaft, and out of the building through its side.
    expect(error(body(21, UPPER_FLOOR, 24), body(21, UPPER_FLOOR, 25))).toBeNull();
    expect(error(body(21, 2, 25.3), body(21, 1.4, 25.3))).toBeNull();
    expect(error(body(21, 2, 25.3), body(21, 2, 24))).toBe('out_of_bounds');
  });

  it('nobody climbs the ladder with full hands, going down is fine', () => {
    const [low, high] = [body(21, 1, 25.3), body(21, 1.3, 25.3)];
    expect(error(low, high)).toBeNull();
    expect(error(low, high, true)).toBe('blocked');
    expect(error(high, low, true)).toBeNull();
    // A jump at the bottom is not climbing.
    const floor = body(21, LOWER_FLOOR, 25.3);
    expect(error(floor, { ...floor, y: floor.y + 1 }, true)).toBeNull();
  });

  it('nothing is used through the floor', () => {
    sim.round.view.fusePosition = { x: 20, y: UPPER_FLOOR - 1.2, z: 5 };
    sim.player('a').position = body(20, UPPER_FLOOR, 5);
    expect(sim.round.interact('a', 'fuse', (sim.now += 500))).toBe(false);
    sim.player('b').position = body(20, 2, 5);
    expect(sim.round.interact('b', 'fuse', (sim.now += 500))).toBe(true);
  });
});

describe('incidents and rounds', () => {
  it('breaks something every now and then; a lockdown always releases the door', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed < 12; seed++) {
      const s = new Sim(['a', 'b'], seed);
      s.round.start(s.now);
      s.advance(340_000, 250);
      for (const e of s.effects) if (e.kind === 'incident') seen.add(e.incident);
      s.advance(DOOR_LOCKDOWN_MS + 250, 250);
      const { hatch, ...doors } = s.view.doors;
      expect(hatch).toBe('locked'); // nobody opened it, and it is no lockdown
      if (s.view.phase === 'playing') {
        expect(Object.values(doors).filter((d) => d === 'locked').length).toBeLessThan(2);
      }
    }
    expect([...seen].sort()).toEqual(['blackout', 'lockdown', 'steam', 'tremor']);
  });

  it('starts clean again, with a new layout across rounds', () => {
    const layouts = new Set<string>();
    for (let i = 0; i < 12; i++) {
      if (i > 0) {
        sim.advance(361_000, 1000);
        expect(sim.round.start(sim.now)).toBe(true);
      }
      expect(sim.view).toMatchObject({
        phase: 'playing',
        generator: 'noFuse',
        pump: 'noPower',
        exit: 'locked',
        fuse: 'world',
        water: WATER_START,
        round: i + 1,
      });
      layouts.add(
        `${sim.view.fusePosition.x}/${sim.view.documentSpot}/${sim.round.secretSequence.join()}`,
      );
    }
    expect(layouts.size).toBeGreaterThan(6);
    expect(sim.round.start(sim.now)).toBe(false); // already playing
  });

  it('ignores disconnected players and everything outside a round', () => {
    sim.player('a').connected = false;
    expect(sim.use('a', 'fuse')).toBe(false);
    const idle = new Sim(['a']);
    expect(idle.use('a', 'fuse')).toBe(false);
  });
});

/** The middle of the hall: no charging station within reach. */
const away = { x: 0, y: PLAYER_CENTER_Y, z: 0 };
const seconds = (s: number) => sim.advance(s * 1000);
const goTo = (id: string, station: number) => {
  const s = STATION_SPOTS[sim.view.stations[station]!.spot]!;
  sim.player(id).position = {
    x: s.x + Math.sin(s.rotationY) * 0.7,
    y: ROOMS[s.room].floor + PLAYER_CENTER_Y,
    z: s.z + Math.cos(s.rotationY) * 0.7,
  };
};

describe('radio', () => {
  const radio = () => sim.round.radio;
  const talk = (id: string) => radio().press(sim.player(id));
  const battery = (id: string) => radio().batteries.of(sim.player(id));
  /** Uses up some of the battery, away from any station. */
  const use = (id: string, s: number) => {
    talk(id);
    seconds(s);
    radio().release(id);
  };
  beforeEach(() => {
    for (const p of sim.players) p.position = { ...away };
  });

  it('lets one player speak at a time', () => {
    expect(talk('a')).toBe(true);
    expect(talk('b')).toBe(false);
    expect(sim.noticesOf('b')).toEqual(['radio.busy']);
    radio().release('b'); // not theirs to give back
    expect(sim.view.radioSpeaker).toBe('a');
    radio().release('a');
    expect(talk('b')).toBe(true);
  });

  it('holds 30 seconds of talking; listening and waiting use nothing', () => {
    talk('a');
    seconds(20);
    expect(battery('a')).toBeCloseTo(10, 0);
    expect(battery('b')).toBe(30);
    radio().release('a');
    seconds(20);
    expect(battery('a')).toBeCloseTo(10, 0);
    talk('a');
    seconds(10.5);
    expect(battery('a')).toBe(0);
    expect(sim.view.radioSpeaker).toBe('');
    expect(radio().works(sim.player('a'))).toBe(false);
    expect(radio().works(sim.player('b'))).toBe(true);
    expect(talk('a')).toBe(false);
    expect(sim.noticesOf('a')).toEqual(['radio.empty', 'radio.empty']);
  });

  it('refills nothing when a player leaves and comes back, only when a new round starts', () => {
    use('a', 31);
    sim.round.release('a');
    sim.players.shift();
    sim.players.push({ id: 'again', userId: 'user-a', position: { ...away }, connected: true });
    expect(battery('again')).toBe(0);
    expect(talk('again')).toBe(false);
    seconds(400);
    expect(sim.view.phase).toBe('lost');
    sim.round.start(sim.now);
    expect(battery('again')).toBe(30);
    expect(talk('again')).toBe(true);
  });

  it('charges only at a station with power, in about 20 seconds', () => {
    use('a', 31);
    goTo('a', 0);
    seconds(5);
    expect(battery('a')).toBe(0);
    expect(sim.view.stations[0]!.user).toBe('');
    sim.view.generator = 'running';
    seconds(1);
    expect(sim.view.stations[0]!.user).toBe('a');
    expect(radio().works(sim.player('a'))).toBe(false);
    seconds(1.5);
    expect(battery('a')).toBeGreaterThanOrEqual(RADIO.restartSeconds);
    expect(radio().works(sim.player('a'))).toBe(true);
    seconds(17);
    expect(battery('a')).toBeLessThan(30);
    seconds(1);
    expect(battery('a')).toBe(30);
    expect(sim.view.stations[0]!.user).toBe('');
    expect(sim.noticesOf('a').at(-1)).toBe('radio.recharged');
  });

  it('charges one player at a time, whoever came first', () => {
    sim.view.generator = 'running';
    use('a', 10);
    use('b', 10);
    goTo('b', 0);
    seconds(0.2);
    goTo('a', 0);
    seconds(4);
    expect(sim.view.stations[0]!.user).toBe('b');
    expect(battery('a')).toBeCloseTo(20, 0);
    expect(battery('b')).toBeGreaterThan(25);
    sim.player('b').position = { ...away };
    seconds(1);
    expect(sim.view.stations[0]!.user).toBe('a');
    expect(battery('a')).toBeGreaterThan(20.5);
    sim.round.release('a'); // disconnected
    sim.player('a').connected = false;
    expect(sim.view.stations[0]!.user).toBe('');
  });

  it('keeps the station but does not charge while its user talks', () => {
    sim.view.generator = 'running';
    use('a', 10);
    goTo('a', 0);
    seconds(0.2);
    talk('a');
    const before = battery('a');
    seconds(3);
    expect(sim.view.stations[0]!.user).toBe('a');
    expect(battery('a')).toBeCloseTo(before - 3, 1);
  });

  it('puts the stations of each level in different rooms, a long walk apart', () => {
    for (const [level, count] of [3, 2, 2, 1, 0].entries()) {
      const s = new Sim(['a'], level);
      s.round.start(s.now, level + 1);
      expect(s.view.stations).toHaveLength(count);
    }
    const rooms = new Set<string>();
    for (const set of stationSets(3)) {
      const spots = set.map((i) => STATION_SPOTS[i]!);
      expect(new Set(spots.map((p) => p.room)).size).toBe(3);
      for (const p of spots) {
        rooms.add(p.room);
        for (const other of spots) {
          if (p === other) continue;
          expect(walkingDistance(p, other)).toBeGreaterThanOrEqual(RADIO.stationsApart);
        }
      }
    }
    expect([...rooms].sort()).toEqual([
      'control',
      'generator',
      'hall',
      'office',
      'pump',
      'pumpoffice',
      'switchroom',
    ]);
  });

  it('moves the stations from round to round', () => {
    const places = new Set<string>();
    for (let i = 0; i < 12; i++) {
      seconds(400);
      sim.round.start(sim.now);
      places.add(sim.view.stations.map((s) => s.spot).join());
    }
    expect(places.size).toBeGreaterThan(6);
  });

  it('is never needed: a team with empty radios can still escape', () => {
    use('a', 31);
    use('b', 31);
    sim.use('a', 'document');
    expect(sim.documents).toHaveLength(1);
    sim.restorePower('a');
    sim.use('a', 'pump.valve');
    sim.use('b', 'pump.panel');
    sim.use('b', 'exit.override');
    for (const p of sim.players) {
      p.position = { x: EXIT_ZONE.minX + 1, y: PLAYER_CENTER_Y, z: EXIT_ZONE.minZ + 1 };
    }
    seconds(1);
    expect(sim.view.phase).toBe('won');
    expect(sim.view.radioSpeaker).toBe('');
  });

  it('frees the channel when the speaker disconnects or the round ends', () => {
    talk('a');
    sim.round.release('a');
    expect(sim.view.radioSpeaker).toBe('');
    talk('b');
    sim.view.water = 1;
    seconds(0.1);
    expect(sim.view.phase).toBe('lost');
    expect(sim.view.radioSpeaker).toBe('');
    expect(talk('b')).toBe(false);
  });
});

describe('flashlight', () => {
  const lights = () => sim.round.flashlights;
  const press = (id: string, on: boolean) => lights().switch(sim.player(id), on);
  const isOn = (id: string) => lights().isOn(sim.player(id));
  const left = (id: string) => lights().batteries.of(sim.player(id));
  const talkLeft = (id: string) => sim.round.radio.batteries.of(sim.player(id));
  const station = () => sim.view.stations[0]!;
  const choose = (id: string, device: 'radio' | 'flashlight') =>
    sim.round.stations.choose(sim.player(id), device);
  /** Burns some of the light, away from any station. */
  const burn = (id: string, s: number) => {
    press(id, true);
    seconds(s);
    press(id, false);
  };
  const talkFor = (id: string, s: number) => {
    sim.round.radio.press(sim.player(id));
    seconds(s);
    sim.round.radio.release(id);
  };
  beforeEach(() => {
    for (const p of sim.players) p.position = { ...away };
  });

  it('is off until its owner presses F, and drains only while it is on', () => {
    expect(sim.players.map((p) => isOn(p.id))).toEqual([false, false]);
    seconds(20);
    expect(left('a')).toBe(FLASHLIGHT.batterySeconds);
    burn('a', 60);
    expect(left('a')).toBeCloseTo(120, 0);
    expect(left('b')).toBe(180);
    seconds(60); // and nothing comes back by itself
    expect(left('a')).toBeCloseTo(120, 0);
    expect(talkLeft('a')).toBe(RADIO.batterySeconds);
  });

  it('holds three minutes of light, then stays dark', () => {
    press('a', true);
    seconds(178);
    expect(isOn('a')).toBe(true);
    expect(sim.noticesOf('a')).toEqual([]);
    seconds(3);
    expect(isOn('a')).toBe(false);
    expect(left('a')).toBe(0);
    expect(sim.noticesOf('a')).toEqual(['flashlight.empty']);
    press('a', true);
    expect(isOn('a')).toBe(false);
    expect(sim.noticesOf('a')).toEqual(['flashlight.empty', 'flashlight.empty']);
  });

  it('gives nothing away to whoever flicks the switch very fast', () => {
    for (let i = 0; i < 100; i++) {
      press('a', true);
      press('a', false);
      sim.advance(100);
    }
    expect(left('a')).toBeCloseTo(170, 0);
  });

  it('refills nothing when a player leaves and comes back, only when a new round starts', () => {
    press('a', true);
    seconds(100);
    sim.round.release('a');
    sim.players.shift();
    sim.players.push({ id: 'again', userId: 'user-a', position: { ...away }, connected: true });
    seconds(10);
    expect(isOn('again')).toBe(false);
    expect(left('again')).toBeCloseTo(80, 0);
    press('again', true);
    seconds(400);
    expect(sim.view.phase).toBe('lost');
    sim.round.start(sim.now);
    expect(isOn('again')).toBe(false);
    expect(left('again')).toBe(180);
  });

  it('comes back as it was after a lost connection, without having used anything', () => {
    press('a', true);
    seconds(10);
    sim.player('a').connected = false;
    sim.round.release('a');
    seconds(20);
    expect(left('a')).toBeCloseTo(170, 0);
    sim.player('a').connected = true;
    seconds(10);
    expect(isOn('a')).toBe(true);
    expect(left('a')).toBeCloseTo(160, 0);
  });

  it('only shines during a round', () => {
    const idle = new Sim(['a']);
    idle.round.flashlights.switch(idle.player('a'), true);
    expect(idle.round.flashlights.isOn(idle.player('a'))).toBe(false);
    press('a', true);
    sim.view.water = 1;
    seconds(0.1);
    expect(sim.view.phase).toBe('lost');
    expect(isOn('a')).toBe(false);
  });

  it('charges at the same stations, in half a minute, but only while it is off', () => {
    burn('a', 181);
    goTo('a', 0);
    seconds(5);
    expect(station().user).toBe(''); // no power yet
    sim.view.generator = 'running';
    seconds(15);
    expect(station()).toMatchObject({ user: 'a', device: 'flashlight' });
    expect(left('a')).toBeCloseTo(90, 0);
    press('a', true); // F takes it out again
    seconds(1);
    expect(station().user).toBe('');
    expect(left('a')).toBeCloseTo(89, 0);
    press('a', false);
    seconds(15);
    expect(left('a')).toBeLessThan(180);
    seconds(1);
    expect(left('a')).toBe(180);
    expect(station().user).toBe('');
    expect(isOn('a')).toBe(false);
    expect(sim.noticesOf('a').at(-1)).toBe('flashlight.recharged');
  });

  it('shares the station with the radio: one at a time, and the player chooses', () => {
    sim.view.generator = 'running';
    burn('a', 90); // half full
    talkFor('a', 10); // two thirds full
    goTo('a', 0);
    seconds(3);
    expect(station()).toMatchObject({ user: 'a', device: 'flashlight' });
    expect(talkLeft('a')).toBeCloseTo(20, 0);
    choose('a', 'radio');
    const light = left('a');
    seconds(3);
    expect(station().device).toBe('radio');
    expect(talkLeft('a')).toBeCloseTo(24.5, 0);
    expect(left('a')).toBe(light);
    // The radio is full after a while, and then the light goes on.
    seconds(5);
    expect(sim.noticesOf('a')).toEqual(['radio.recharged']);
    expect(station()).toMatchObject({ user: 'a', device: 'flashlight' });
    seconds(20);
    expect(sim.noticesOf('a')).toEqual(['radio.recharged', 'flashlight.recharged']);
    expect(station().user).toBe('');
  });

  it('goes out when its owner puts it into the station', () => {
    sim.view.generator = 'running';
    burn('a', 30);
    press('a', true);
    goTo('a', 0);
    seconds(1);
    expect(station().user).toBe('');
    choose('a', 'flashlight');
    expect(isOn('a')).toBe(false);
    seconds(1);
    expect(station()).toMatchObject({ user: 'a', device: 'flashlight' });
  });

  it('refuses a choice without a station, without power, when full or when someone else is there', () => {
    burn('a', 30);
    burn('b', 30);
    choose('a', 'flashlight');
    expect(sim.view.stations.every((s) => s.user === '')).toBe(true);
    goTo('a', 0);
    choose('a', 'flashlight');
    expect(station().user).toBe('');
    sim.view.generator = 'running';
    goTo('b', 0);
    choose('b', 'flashlight');
    choose('a', 'flashlight');
    expect(station().user).toBe('b');
    choose('b', 'radio'); // full
    expect(station()).toMatchObject({ user: 'b', device: 'flashlight' });
  });

  it('lets whoever is waiting go before the second device', () => {
    sim.view.generator = 'running';
    burn('a', 30);
    talkFor('a', 5);
    burn('b', 30);
    goTo('a', 0);
    seconds(0.2);
    goTo('b', 0);
    choose('a', 'radio');
    seconds(4);
    expect(talkLeft('a')).toBe(30);
    expect(station()).toMatchObject({ user: 'b', device: 'flashlight' });
    seconds(6);
    expect(station()).toMatchObject({ user: 'a', device: 'flashlight' });
  });
});
