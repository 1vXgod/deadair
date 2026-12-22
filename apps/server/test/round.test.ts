import {
  DOCUMENT_SPOTS,
  DOOR_AUTO_CLOSE_MS,
  DOOR_LOCKDOWN_MS,
  DOORS,
  EXIT_ZONE,
  FUSE_SPOTS,
  GENERATOR_START_MS,
  GENERATOR_TRIP_MS,
  INTERACT_POINTS,
  PLAYER_CENTER_Y,
  PUMP_WINDOW_MS,
  roomAt,
  SEQUENCE_LENGTH,
  spawnCenter,
  SPAWN_POINTS,
  SWITCH_COLORS,
  WATER_START,
  type Announcement,
  type InteractableId,
  type Notice,
  type SwitchColor,
  type WorldEffect,
} from '@deadair/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { facilityMoveError, FacilityRound, type RoundPlayer } from '../src/game/round.js';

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
      this.players.push({ id, position: spawnCenter(i), connected: true });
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
  /** Stands the player next to the target (on its floor) and presses E. */
  use(id: string, target: InteractableId) {
    const p =
      target === 'fuse'
        ? this.view.fusePosition
        : target === 'document'
          ? DOCUMENT_SPOTS[this.view.documentSpot]!
          : INTERACT_POINTS[target];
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

let sim: Sim;
beforeEach(() => {
  sim = new Sim(['a', 'b']);
  sim.round.start(sim.now);
});

describe('layout', () => {
  it('puts every spawn, fuse and document inside the building, never in the generator room', () => {
    for (const p of SPAWN_POINTS) expect(roomAt(p.x, p.z)).toBe('hall');
    for (const p of FUSE_SPOTS) expect(roomAt(p.x, p.z)).toBe(p.room);
    for (const p of DOCUMENT_SPOTS) expect(roomAt(p.x, p.z)).toBe(p.room);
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

  it('cannot be reached through: nothing behind a shut door can be used', () => {
    sim.round.view.fusePosition = { x: 19.8, y: 1, z: 0 };
    sim.player('a').position = { x: 18.2, y: PLAYER_CENTER_Y, z: 0 };
    expect(sim.round.interact('a', 'fuse', sim.now + 500)).toBe(false);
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
      if (s.view.phase === 'playing') {
        expect(Object.values(s.view.doors).filter((d) => d === 'locked').length).toBeLessThan(2);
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
