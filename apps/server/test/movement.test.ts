import {
  FALL,
  floorHeight,
  freshStamina,
  LADDER_SPEED,
  LOWER_FLOOR,
  maySprint,
  NETWORK_TICK_HZ,
  PLAYER_CENTER_Y,
  quantizePosition,
  restStamina,
  SPAWN_CENTER,
  spendStamina,
  SPRINT_SPEED,
  STAIRS,
  STAMINA,
  STAIRWELL,
  travelSeconds,
  UPPER_FLOOR,
  WALK_SPEED,
  walkSpeed,
} from '@deadair/shared';
import { describe, expect, it } from 'vitest';
import { RingBuffer, SlidingWindowLimiter } from '../src/realtime/chat.js';
import {
  apparentStamina,
  createTrack,
  OffenceCounter,
  passTime,
  validateMove,
  type MovementTrack,
  type Vec3,
} from '../src/realtime/movement.js';

const TICK_MS = 1000 / NETWORK_TICK_HZ;
const GROUND_Y = SPAWN_CENTER.y;

/** Simulates a client walking in +x at `speed` m/s, one update per tick. */
function run(track: MovementTrack, speed: number, ticks: number, start = 0) {
  const results = [];
  for (let i = 1; i <= ticks; i++) {
    const next: Vec3 = { ...track.position, x: track.position.x + speed / NETWORK_TICK_HZ };
    results.push(validateMove(track, next, 'run', start + i * TICK_MS));
  }
  return results;
}

describe('validateMove', () => {
  it('accepts walking and sprinting at legal speed for a long time', () => {
    const track = createTrack({ x: -50, y: GROUND_Y, z: 0 }, 0);
    expect(run(track, WALK_SPEED, 100).every((r) => r.ok)).toBe(true);
    expect(run(track, SPRINT_SPEED, 100, 100 * TICK_MS).every((r) => r.ok)).toBe(true);
  });

  it('accepts a burst of updates that arrive together after a stall', () => {
    const track = createTrack({ x: 0, y: GROUND_Y, z: 0 }, 0);
    // 10 updates covering 0.5 s of sprinting, all received at t = 500 ms.
    for (let i = 1; i <= 10; i++) {
      const next = { ...track.position, x: (i * SPRINT_SPEED) / NETWORK_TICK_HZ };
      expect(validateMove(track, next, 'run', 500).ok).toBe(true);
    }
  });

  it('rejects a speed hack and leaves the position unchanged', () => {
    const track = createTrack({ x: 0, y: GROUND_Y, z: 0 }, 0);
    const results = run(track, SPRINT_SPEED * 2, 40);
    expect(results.filter((r) => !r.ok && r.reason === 'too_fast').length).toBeGreaterThan(10);
    // Accepted progress never exceeds what a legal sprinter could cover (+ slack).
    expect(track.position.x).toBeLessThanOrEqual(SPRINT_SPEED * 1.25 * 2 + 0.5 + 1e-9);
  });

  it('does not let a client gain speed by sending updates faster than 20 Hz', () => {
    const track = createTrack({ x: 0, y: GROUND_Y, z: 0 }, 0);
    // 100 updates per second, each 0.2 m: 20 m/s if all were accepted.
    for (let i = 1; i <= 200; i++) {
      validateMove(track, { ...track.position, x: track.position.x + 0.2 }, 'run', i * 10);
    }
    expect(track.position.x).toBeLessThanOrEqual(SPRINT_SPEED * 1.25 * 2 + 0.5 + 1e-9);
  });

  it('rejects a teleport even with a full budget', () => {
    const track = createTrack({ x: 0, y: GROUND_Y, z: 0 }, 0);
    expect(validateMove(track, { x: 7, y: GROUND_Y, z: 0 }, 'run', 5_000)).toEqual({
      ok: false,
      reason: 'teleport',
    });
    expect(track.position.x).toBe(0);
  });

  it('rejects positions outside the world', () => {
    const track = createTrack({ x: 59, y: GROUND_Y, z: 0 }, 0);
    expect(validateMove(track, { x: 62, y: GROUND_Y, z: 0 }, 'run', 1000)).toEqual({
      ok: false,
      reason: 'out_of_bounds',
    });
    expect(validateMove(track, { x: 59, y: 31, z: 0 }, 'jump', 2000).ok).toBe(false);
  });

  it('allows a normal jump but not flying or chained jumps upward', () => {
    const track = createTrack({ x: 0, y: GROUND_Y, z: 0 }, 0);
    expect(validateMove(track, { x: 0, y: GROUND_Y + 1.0, z: 0 }, 'jump', 300).ok).toBe(true);
    expect(validateMove(track, { x: 0, y: GROUND_Y + 1.5, z: 0 }, 'jump', 350).ok).toBe(true);
    expect(validateMove(track, { x: 0, y: GROUND_Y + 2.5, z: 0 }, 'jump', 400)).toEqual({
      ok: false,
      reason: 'too_high',
    });
    // Landing back down re-grounds the player, and a fresh jump is fine again.
    expect(validateMove(track, { x: 0, y: GROUND_Y, z: 0 }, 'idle', 900).ok).toBe(true);
    expect(validateMove(track, { x: 0, y: GROUND_Y + 1.0, z: 0 }, 'jump', 1200).ok).toBe(true);
  });

  it('accepts a respawn to the spawn point after falling off the world', () => {
    const track = createTrack({ x: 40, y: -19.5, z: 40 }, 0);
    expect(validateMove(track, { ...SPAWN_CENTER }, 'fall', 100).ok).toBe(true);
    // But not a "respawn" while standing on the ground far away.
    const standing = createTrack({ x: 40, y: GROUND_Y, z: 40 }, 0);
    expect(validateMove(standing, { ...SPAWN_CENTER }, 'idle', 100).ok).toBe(false);
  });
});

/** Repeatable random numbers from 0 to 1. */
function random(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
    return s / 2_147_483_648;
  };
}

/**
 * The real client, frame by frame: sprints, walks, stands and jumps at random, holds the sprint key
 * when empty, and slows down gradually like the controller does. Updates take 20 to 400 ms.
 */
function honestClient(seed: number, seconds: number) {
  const next = random(seed);
  const own = freshStamina();
  let emptySince = Infinity;
  const packets: {
    at: number;
    x: number;
    y: number;
    state: 'idle' | 'walk' | 'run' | 'jump';
    /** Seconds since the bar ran empty, while it is. */ exhaustedFor: number;
  }[] = [];
  let [x, pace, direction, until, wants] = [0, WALK_SPEED, 1, 0, 'run'];
  let [arrives, jump, stalled] = [0, 0, 0];
  for (let frame = 0; frame < seconds * 60; frame++) {
    const t = frame / 60;
    if (t >= until) {
      wants = ['run', 'run', 'walk', 'stand'][Math.floor(next() * 4)]!;
      until = t + 0.3 + next() * (wants === 'run' ? 12 : 5);
      if (next() < 0.3) {
        jump = t + 0.35;
        spendStamina(own, STAMINA.jumpCost);
      }
      if (next() < 0.1) stalled = t + 0.7;
    }
    const running = wants === 'run' && maySprint(own, false);
    if (running) spendStamina(own, 1 / 60 / STAMINA.sprintSeconds);
    else restStamina(own, 1 / 60, wants === 'stand');
    pace += ((running ? SPRINT_SPEED : walkSpeed(own)) - pace) * (1 - Math.exp(-6 / 60));
    if (Math.abs(x) > 50) direction = -Math.sign(x);
    if (wants !== 'stand') x += (direction * pace) / 60;
    emptySince = own.exhausted ? Math.min(emptySince, t) : Infinity;
    if (frame % 3 > 0) continue;
    // In order, but late by a changing amount, sometimes in a burst after a stall.
    arrives = Math.max(arrives, t * 1000 + 20 + next() * 130, stalled > t ? stalled * 1000 : 0);
    packets.push({
      at: arrives,
      x: quantizePosition(x) / 100,
      y: GROUND_Y + (t < jump ? 0.8 : 0),
      exhaustedFor: t - emptySince,
      state: t < jump ? 'jump' : wants === 'stand' ? 'idle' : running ? 'run' : 'walk',
    });
  }
  return packets;
}

describe('stamina on the server', () => {
  it('never corrects an honest client, whatever it does and however uneven the network', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const track = createTrack({ x: 0, y: GROUND_Y, z: 0 }, 0);
      let last = { x: 0, state: '' };
      let tick = 0;
      for (const { at, x, y, state, exhaustedFor } of honestClient(seed, 240)) {
        for (; tick < at; tick += 100) passTime(track, tick);
        if (x === last.x && state === last.state) continue; // idle players send nothing
        last = { x, state };
        const result = validateMove(track, { x, y, z: 0 }, state, at);
        const when = `seed ${seed} at ${(at / 1000).toFixed(1)} s`;
        expect(result, when).toEqual({ ok: true });
        track.winded = exhaustedFor >= 0;
        // The others hear the panting, too.
        if (exhaustedFor >= 0) expect(apparentStamina(track).exhausted, when).toBe(true);
      }
    }
  });

  /** Metres a client covers that always asks for sprint speed, lying about it as `claim`. */
  function cheat(seconds: number, claim: 'walk' | 'run', heavy = false) {
    const track = createTrack({ x: 0, y: GROUND_Y, z: 0 }, 0);
    let [metres, direction] = [0, 1];
    for (let i = 1; i <= seconds * NETWORK_TICK_HZ; i++) {
      if (Math.abs(track.position.x) > 50) direction = -Math.sign(track.position.x);
      const step = SPRINT_SPEED / NETWORK_TICK_HZ;
      const next = { ...track.position, x: track.position.x + direction * step };
      if (validateMove(track, next, claim, i * TICK_MS, undefined, heavy).ok) metres += step;
    }
    return metres;
  }

  it('a client that ignores its stamina gains nothing, whatever it claims to do', () => {
    // Compared with someone who simply holds the sprint key for 2 minutes. The rest is what a
    // clever honest runner gains too, plus the small allowance for delays.
    let honest = 0;
    while (travelSeconds(honest) < 120) honest += 5;
    for (const claim of ['walk', 'run'] as const) {
      expect(cheat(120, claim)).toBeLessThan(honest * 1.12);
    }
    expect(honest * 1.12).toBeLessThan(SPRINT_SPEED * 120 * 0.85);
  });

  it('nobody sprints with a heavy item', () => {
    // Apart from the short allowance for delays.
    expect(cheat(20, 'run', true)).toBeLessThan(WALK_SPEED * 1.06 * 20 + 6);
    expect(cheat(7, 'run')).toBeGreaterThan(SPRINT_SPEED * 6.9);
  });

  it('others notice when an honest player runs empty, and when a cheat does', () => {
    for (const claim of ['run', 'walk'] as const) {
      const track = createTrack({ x: 0, y: GROUND_Y, z: 0 }, 0);
      const back = 5 * NETWORK_TICK_HZ;
      for (let i = 1; !apparentStamina(track).exhausted; i++) {
        const step = (Math.floor(i / back) % 2 ? -1 : 1) * (SPRINT_SPEED / NETWORK_TICK_HZ);
        validateMove(track, { ...track.position, x: track.position.x + step }, claim, i * TICK_MS);
        expect(i * TICK_MS).toBeLessThan(claim === 'run' ? 8_100 : 11_000);
      }
      passTime(track, 60_000);
      expect(apparentStamina(track)).toEqual({ level: 1, exhausted: false });
    }
  });

  it('counts jumps, and lets someone who stands still recover without any updates', () => {
    const track = createTrack({ x: 0, y: GROUND_Y, z: 0 }, 0);
    const jumping = { x: 0, y: GROUND_Y + 0.8, z: 0 };
    validateMove(track, jumping, 'jump', 50);
    validateMove(track, jumping, 'jump', 100);
    expect(track.stamina.level).toBeCloseTo(1 - STAMINA.jumpCost, 5);
    validateMove(track, { ...jumping, y: GROUND_Y }, 'idle', 400);
    passTime(track, 500);
    expect(track.stamina.level).toBeLessThan(1);
    passTime(track, 4_000);
    expect(track.stamina.level).toBe(1);
  });
});

describe('stairs, the ladder and falls on the server', () => {
  const { startX, endX } = STAIRWELL;
  /** Someone on the first flight of the stairs, `x` metres east. */
  const onStairs = (x: number): Vec3 => ({
    x,
    y: floorHeight(x, -6.5, STAIRWELL.landing) + PLAYER_CENTER_Y,
    z: -6.5,
  });
  const at = (x: number, feet: number, z: number): Vec3 => ({ x, y: feet + PLAYER_CENTER_Y, z });

  /**
   * Goes up the same flight again and again at `speed`; coming down costs nothing here. Returns the
   * metres that the server let through and what is left of the stamina.
   */
  function climb(speed: number, seconds: number, heavy = false) {
    const track = createTrack(onStairs(startX), 0);
    let metres = 0;
    const step = speed / NETWORK_TICK_HZ;
    for (let i = 1; i <= seconds * NETWORK_TICK_HZ; i++) {
      if (track.position.x + step > endX) track.position = onStairs(startX);
      const next = onStairs(track.position.x + step);
      if (validateMove(track, next, 'run', i * TICK_MS, undefined, heavy).ok) metres += step;
    }
    return { metres, left: track.stamina.level };
  }

  it('sprinting up the stairs costs half as much again as on the level', () => {
    const up = climb(SPRINT_SPEED * STAIRS.upSpeed, 3).left;
    const track = createTrack({ x: 0, y: GROUND_Y, z: 0 }, 0);
    run(track, SPRINT_SPEED, 3 * NETWORK_TICK_HZ);
    expect((1 - up) / (1 - track.stamina.level)).toBeGreaterThan(STAIRS.upStamina * 0.9);
    expect((1 - up) / (1 - track.stamina.level)).toBeLessThan(STAIRS.upStamina * 1.1);
  });

  it('nobody gets up faster than the stairs allow, least of all with full hands', () => {
    const slowed = WALK_SPEED * STAIRS.upSpeed * STAIRS.heavySpeed;
    // Besides the short allowance for delays.
    expect(climb(slowed, 20, true).metres).toBeGreaterThan(slowed * 18.5);
    expect(climb(WALK_SPEED, 20, true).metres).toBeLessThan(slowed * 1.06 * 20 + 6);
    expect(climb(SPRINT_SPEED, 20, true).metres).toBeLessThan(slowed * 1.06 * 20 + 6);
  });

  it('lets people climb the ladder at its own speed and not much faster', () => {
    const climbed = (speed: number, seconds: number, tired: boolean) => {
      const track = createTrack(at(21, LOWER_FLOOR, 25), 0);
      if (tired) spendStamina(track.stamina, 1);
      for (let i = 1; i <= seconds * NETWORK_TICK_HZ; i++) {
        const y = Math.min(UPPER_FLOOR + PLAYER_CENTER_Y, track.position.y + speed / 20);
        const result = validateMove(track, { ...track.position, y }, 'climb', i * TICK_MS);
        if (!tired) expect(result.ok).toBe(true);
      }
      return track.position.y - PLAYER_CENTER_Y - LOWER_FLOOR;
    };
    const whole = UPPER_FLOOR - LOWER_FLOOR;
    expect(climbed(LADDER_SPEED, whole / LADDER_SPEED + 0.1, false)).toBeCloseTo(whole, 2);
    expect(climbed(LADDER_SPEED * 2, 2, true)).toBeLessThan(LADDER_SPEED * 2 + 1.2);
  });

  it('believes a jump over the railing, and then a limp instead of a sprint', () => {
    const fall = (feet: number) => {
      const track = createTrack(at(22, feet, 0), 0);
      let now = 0;
      for (let y = feet - 0.4; y > 0; y -= 0.4) {
        validateMove(track, at(22, y, 0), 'fall', (now += TICK_MS));
      }
      expect(validateMove(track, at(22, 0, 0), 'idle', (now += TICK_MS)).ok).toBe(true);
      const start = track.position.x;
      for (let i = 0; i < 3 * NETWORK_TICK_HZ; i++) {
        const next = { ...track.position, x: track.position.x + SPRINT_SPEED / NETWORK_TICK_HZ };
        validateMove(track, next, 'run', (now += TICK_MS));
      }
      return track.position.x - start;
    };
    // Besides what the allowances for delays give once.
    const spare = WALK_SPEED + STAMINA.graceSeconds * (SPRINT_SPEED - WALK_SPEED);
    expect(fall(UPPER_FLOOR)).toBeLessThan(3 * WALK_SPEED * FALL.limpFactor * 1.06 + spare);
    expect(fall(STAIRWELL.landing)).toBeGreaterThan(SPRINT_SPEED * 2.8);
  });

  it('believes nobody who claims to stand in the air: the upper floor needs the stairs', () => {
    for (const state of ['idle', 'jump', 'climb', 'walk'] as const) {
      const track = createTrack(at(27, 0, 3), 0);
      for (let i = 1; i <= 400; i++) {
        validateMove(track, { ...track.position, y: track.position.y + 0.2 }, state, i * TICK_MS);
      }
      expect(track.position.y - PLAYER_CENTER_Y, state).toBeLessThan(UPPER_FLOOR - 0.7);
    }
  });

  it('puts whoever gets out of the building back where they last stood', () => {
    const outside = () => 'out_of_bounds' as const;
    const track = createTrack(at(22, UPPER_FLOOR, 5.6), 0);
    expect(validateMove(track, at(22, 4, 5.2), 'fall', 100).ok).toBe(true);
    expect(validateMove(track, at(22, 3, 5.2), 'fall', 150).ok).toBe(true);
    expect(validateMove(track, at(22, -2, 5.2), 'fall', 300, outside)).toEqual({
      ok: false,
      reason: 'out_of_bounds',
    });
    expect(track.position).toEqual(at(22, UPPER_FLOOR, 5.6));
  });
});

describe('OffenceCounter', () => {
  it('reports once per window after the threshold', () => {
    const counter = new OffenceCounter(3, 1000);
    expect(counter.record(0)).toBeNull();
    expect(counter.record(10)).toBeNull();
    expect(counter.record(20)).toBe(3);
    expect(counter.record(30)).toBeNull();
    // At 1100 only the event at 30 ms is still inside the 1 s window.
    expect(counter.record(1100)).toBeNull();
    expect(counter.record(1105)).toBeNull();
    expect(counter.record(1110)).toBe(3);
  });
});

describe('chat helpers', () => {
  it('allows 5 messages per 5 seconds per player', () => {
    const limiter = new SlidingWindowLimiter(5, 5000);
    for (let i = 0; i < 5; i++) expect(limiter.tryConsume('a', i * 100)).toBe(true);
    expect(limiter.tryConsume('a', 600)).toBe(false);
    expect(limiter.tryConsume('b', 600)).toBe(true);
    expect(limiter.tryConsume('a', 5001)).toBe(true);
  });

  it('keeps only the latest entries', () => {
    const buffer = new RingBuffer<number>(3);
    for (let i = 1; i <= 5; i++) buffer.push(i);
    expect(buffer.toArray()).toEqual([3, 4, 5]);
  });
});
