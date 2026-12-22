import {
  MAX_JUMP_HEIGHT,
  RESPAWN_Y,
  SPAWN_CENTER,
  SPRINT_SPEED,
  WORLD_HALF_SIZE,
  WORLD_MAX_Y,
  WORLD_MIN_Y,
  type MovementState,
} from '@deadair/shared';

/**
 * Server-side validation of client-predicted movement.
 *
 * The client moves its own character immediately and reports its position at 20 Hz;
 * the server decides whether that position was reachable. Updates arrive in bursts
 * over real networks, so horizontal speed is checked with a distance budget (a token
 * bucket refilled at the maximum legal speed) instead of per-packet speed.
 */

/** 25% over sprint speed absorbs timing jitter and physics rounding. */
export const MAX_HORIZONTAL_SPEED = SPRINT_SPEED * 1.25;
/** At most one second of movement may be "saved up" (e.g. after a network stall). */
export const MAX_BUDGET_SECONDS = 1;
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
}

export function createTrack(position: Vec3, now: number): MovementTrack {
  return { position: { ...position }, groundY: position.y, budget: 0, lastAt: now };
}

const AIRBORNE: ReadonlySet<MovementState> = new Set(['jump', 'fall']);

export type MoveResult = { ok: true } | { ok: false; reason: MoveRejection };

/**
 * Checks `next` against the track and, when accepted, advances the track. A rejected
 * update leaves the position unchanged (the caller corrects the client to it).
 * `site` adds the building's own rules (walls, shut doors) once the speed is legal.
 */
export function validateMove(
  track: MovementTrack,
  next: Vec3,
  state: MovementState,
  now: number,
  site?: (from: Vec3, to: Vec3) => MoveRejection | null,
): MoveResult {
  const elapsed = Math.max(0, Math.min(now - track.lastAt, MAX_BUDGET_SECONDS * 1000)) / 1000;
  track.lastAt = now;
  track.budget = Math.min(
    track.budget + elapsed * MAX_HORIZONTAL_SPEED,
    MAX_BUDGET_SECONDS * MAX_HORIZONTAL_SPEED,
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
