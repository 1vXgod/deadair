import {
  freshStamina,
  MAX_JUMP_HEIGHT,
  maySprint,
  RESPAWN_Y,
  restStamina,
  SPAWN_CENTER,
  spendStamina,
  SPRINT_SPEED,
  STAMINA,
  WALK_SPEED,
  walkSpeed,
  WORLD_HALF_SIZE,
  WORLD_MAX_Y,
  WORLD_MIN_Y,
  type MovementState,
  type Stamina,
} from '@deadair/shared';

/**
 * Server-side validation of client-predicted movement.
 *
 * The client moves its own character immediately and reports its position at 20 Hz;
 * the server decides whether that position was reachable. Updates arrive in bursts
 * over real networks, so horizontal speed is checked with a distance budget (a token
 * bucket refilled at the maximum legal speed) instead of per-packet speed.
 *
 * Stamina is counted from the distance too, never from what the client claims: walking
 * speed is free, and every metre beyond it is sprinting that has to be paid for. The
 * server's count is a little kinder than the client's own (see `rest`), so an honest
 * client always stops sprinting before the server would have to correct it.
 */

/** 25% over sprint speed absorbs timing jitter and physics rounding. */
export const MAX_HORIZONTAL_SPEED = SPRINT_SPEED * 1.25;
/** At most one second of movement may be "saved up" (e.g. after a network stall). */
export const MAX_BUDGET_SECONDS = 1;
/** Physics and centimetre rounding may make a walk look this much faster. */
const WALK_MARGIN = 1.06;
/** The server's refill starts this much earlier than the client's: updates arrive unevenly. */
const WAIT_HEAD_START = 0.25;
/** No update for this long means that the player stands still. */
const IDLE_MS = 250;
/** Rather out of breath a moment early than never: updates arrive unevenly. */
const APPARENT_DRAIN = 1.05;
/**
 * How far the budget may go into debt, for rounding and collision push-out. This is a
 * one-off allowance (spending it leaves the budget negative), never a per-packet bonus,
 * so sustained speed can't exceed MAX_HORIZONTAL_SPEED.
 */
export const DISTANCE_SLACK = 0.5;
/** No single update may move further than this, whatever the budget: a teleport. */
export const TELEPORT_DISTANCE = 6;
/** Height above the last grounded point a jump may reach (includes step-up). */
export const MAX_RISE = MAX_JUMP_HEIGHT + 0.6;
/** Edge margin: the plaza is walled at ±WORLD_HALF_SIZE; allow the capsule radius and rounding. */
export const BOUNDS_MARGIN = 1;

export type MoveRejection = 'out_of_bounds' | 'teleport' | 'too_fast' | 'too_high' | 'blocked';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface MovementTrack {
  /** Last accepted position (capsule centre, metres). */
  position: Vec3;
  /** Height of the last position reported while on the ground. */
  groundY: number;
  /** Remaining horizontal distance budget, metres. */
  budget: number;
  /** Server time (ms) of the last update, accepted or not. */
  lastAt: number;
  stamina: Stamina;
  /** The same, also believing the client when it says that it sprints: what others hear. */
  apparent: Stamina;
  apparentAt: number;
  /** The client says that it ran empty. */
  winded: boolean;
  /** What the client last said it does. A jump doesn't interrupt a sprint. */
  gait: 'stand' | 'walk' | 'run';
  /** Metres that still count as walking. */
  walk: number;
  /** Seconds of sprinting tolerated although the stamina says no. */
  grace: number;
  /** Server time (ms) up to which the stamina has been counted. */
  countedAt: number;
  jumping: boolean;
}

export function createTrack(position: Vec3, now: number): MovementTrack {
  return {
    position: { ...position },
    groundY: position.y,
    budget: 0,
    lastAt: now,
    stamina: freshStamina(),
    apparent: freshStamina(),
    apparentAt: now,
    gait: 'stand',
    winded: false,
    walk: 0,
    grace: STAMINA.graceSeconds,
    countedAt: now,
    jumping: false,
  };
}

/** The time since the last count was spent without sprinting. */
function rest(track: MovementTrack, now: number) {
  const seconds = Math.max(0, now - track.countedAt) / 1000;
  track.countedAt = now;
  restStamina(track.stamina, seconds, true, STAMINA.waitSeconds - WAIT_HEAD_START);
}

/** Call regularly: someone who stands still sends nothing, but gets their breath back. */
export function passTime(track: MovementTrack, now: number) {
  if (now - track.lastAt > IDLE_MS) rest(track, now);
  // After a second without news from a runner, they are gone rather than still running.
  if (now - track.lastAt > MAX_BUDGET_SECONDS * 1000) track.gait = 'stand';
  breathe(track, now);
}

/** The time since the last look was spent the way the client last said. */
function breathe(track: MovementTrack, now: number) {
  const seconds = Math.max(0, now - track.apparentAt) / 1000;
  track.apparentAt = now;
  if (track.gait === 'run') {
    spendStamina(track.apparent, (seconds * APPARENT_DRAIN) / STAMINA.sprintSeconds);
  } else {
    restStamina(track.apparent, seconds, track.gait === 'stand');
  }
}

/** How out of breath this player is for everyone around. Never less than the server's own count. */
export function apparentStamina({ stamina, apparent, winded }: MovementTrack) {
  return {
    level: Math.min(stamina.level, apparent.level),
    exhausted: winded || stamina.exhausted || apparent.exhausted,
  };
}

/** Pays for `metres`. False when that was a sprint this player can't do now. */
function payForMove(track: MovementTrack, metres: number, now: number, heavy: boolean): boolean {
  const sprinted = Math.max(0, metres - track.walk) / (SPRINT_SPEED - WALK_SPEED);
  const allowed = maySprint(track.stamina, heavy);
  if (!allowed && sprinted > track.grace) return false;
  track.walk = Math.max(0, track.walk - metres);
  if (sprinted > 0 && allowed) {
    track.countedAt = now;
    spendStamina(track.stamina, sprinted / STAMINA.sprintSeconds);
  } else {
    track.grace -= sprinted;
    rest(track, now);
  }
  return true;
}

const AIRBORNE: ReadonlySet<MovementState> = new Set(['jump', 'fall']);

export type MoveResult = { ok: true } | { ok: false; reason: MoveRejection };

/**
 * Checks `next` against the track and, when accepted, advances the track. A rejected
 * update leaves the position unchanged (the caller corrects the client to it).
 * `site` adds the building's own rules (walls, shut doors) once the speed is legal.
 * `heavy`: carries something that rules out sprinting.
 */
export function validateMove(
  track: MovementTrack,
  next: Vec3,
  state: MovementState,
  now: number,
  site?: (from: Vec3, to: Vec3) => MoveRejection | null,
  heavy = false,
): MoveResult {
  const elapsed = Math.max(0, Math.min(now - track.lastAt, MAX_BUDGET_SECONDS * 1000)) / 1000;
  track.lastAt = now;
  track.budget = Math.min(
    track.budget + elapsed * MAX_HORIZONTAL_SPEED,
    MAX_BUDGET_SECONDS * MAX_HORIZONTAL_SPEED,
  );
  track.walk = Math.min(
    track.walk + elapsed * walkSpeed(track.stamina) * WALK_MARGIN,
    MAX_BUDGET_SECONDS * WALK_SPEED,
  );
  track.grace = Math.min(
    STAMINA.graceSeconds,
    track.grace + (elapsed * STAMINA.graceSeconds) / STAMINA.graceRefillSeconds,
  );

  if (
    Math.abs(next.x) > WORLD_HALF_SIZE + BOUNDS_MARGIN ||
    Math.abs(next.z) > WORLD_HALF_SIZE + BOUNDS_MARGIN ||
    next.y < WORLD_MIN_Y ||
    next.y > WORLD_MAX_Y
  ) {
    return { ok: false, reason: 'out_of_bounds' };
  }

  // A player who fell off the world respawns at the spawn point: the one legal jump.
  if (track.position.y < RESPAWN_Y + 2 && distance(next, SPAWN_CENTER) < 1.5) {
    accept(track, next, state, 0);
    return { ok: true };
  }

  const horizontal = Math.hypot(next.x - track.position.x, next.z - track.position.z);
  if (Math.hypot(horizontal, next.y - track.position.y) > TELEPORT_DISTANCE) {
    return { ok: false, reason: 'teleport' };
  }
  if (horizontal > track.budget + DISTANCE_SLACK) {
    return { ok: false, reason: 'too_fast' };
  }
  if (next.y - track.groundY > MAX_RISE) {
    return { ok: false, reason: 'too_high' };
  }
  const siteError = site?.(track.position, next);
  if (siteError) return { ok: false, reason: siteError };
  if (!payForMove(track, horizontal, now, heavy)) return { ok: false, reason: 'too_fast' };
  breathe(track, now);
  if (!AIRBORNE.has(state)) {
    track.gait = state === 'run' ? 'run' : state === 'walk' ? 'walk' : 'stand';
  }
  if (state === 'jump' && !track.jumping) {
    spendStamina(track.stamina, STAMINA.jumpCost);
    spendStamina(track.apparent, STAMINA.jumpCost);
  }
  track.jumping = state === 'jump';

  accept(track, next, state, horizontal);
  return { ok: true };
}

function accept(track: MovementTrack, next: Vec3, state: MovementState, spent: number) {
  track.budget = Math.max(-DISTANCE_SLACK, track.budget - spent);
  track.position = { ...next };
  // Grounded reports set the reference height for the next jump. While airborne the
  // reference only ever moves down (landing lower), so chaining jumps gains nothing.
  if (!AIRBORNE.has(state) || next.y < track.groundY) track.groundY = next.y;
}

function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/**
 * Counts rejections per player in a sliding window, so repeat offenders can be logged
 * (once per window) without logging every dropped packet.
 */
export class OffenceCounter {
  private readonly times: number[] = [];
  private lastReportAt = -Infinity;

  constructor(
    private readonly threshold = 10,
    private readonly windowMs = 10_000,
  ) {}

  /** Records a rejection; returns the count to report, or null if nothing to log yet. */
  record(now: number): number | null {
    this.times.push(now);
    while (this.times.length && this.times[0]! <= now - this.windowMs) this.times.shift();
    if (this.times.length >= this.threshold && now - this.lastReportAt >= this.windowMs) {
      this.lastReportAt = now;
      return this.times.length;
    }
    return null;
  }
}
