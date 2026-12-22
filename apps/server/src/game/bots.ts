import {
  DOORS,
  floorHeight,
  footing,
  LOBBY_POINTS,
  nearestRoutePoint,
  PLAYER_CENTER_Y,
  ROOM_CAPACITY_DEFAULT,
  route,
  ROUTE_POINTS,
  SPAWN_POINTS,
  spawnCenter,
  WALK_SPEED,
  type BotOrder,
  type DoorId,
  type HoldId,
  type MovementState,
  type Point3,
  type RoutePoint,
  type RouteStep,
} from '@deadair/shared';
import type { FacilityRound, RoundPlayer } from './round.js';

/**
 * Stand-ins for team mates while one person tests: they walk the real ways, take the stairs, open
 * doors by asking like everybody else, and hold a wheel or a switch when told. They solve nothing.
 * Never on a public server (see `botsAllowed`).
 */
export interface Bot {
  readonly id: string;
  readonly name: string;
  position: Point3;
  facing: number;
  state: MovementState;
}

type Task = Exclude<BotOrder, 'add' | 'remove'>;
const HOLDS: Partial<Record<Task, HoldId>> = {
  valve: 'pump.valve',
  left: 'pump.left',
  right: 'pump.right',
  panel: 'pump.panel',
};
/** Where a task is done, and which way to look there. */
const GOALS: Partial<Record<Task, readonly [RoutePoint, facing: number]>> = {
  valve: ['valve', 0],
  left: ['valve', 0],
  right: ['valve', 0],
  panel: ['panel', -Math.PI / 2],
  lift: ['lift', 0],
};
const WHEEL: readonly Task[] = ['valve', 'left', 'right'];

const NEAR = 0.05;
/** They stop this far from whoever they follow... */
const COMPANY = 2.4;
/** ...and look where they went this often. */
const LOOK_MS = 500;
const RETRY_MS = 900;
/** Side by side, not inside each other. */
const ASIDE = [0, -0.55, 0.55, -1.1, 1.1, -1.6, 1.6];

class Walker implements Bot {
  state: MovementState = 'idle';
  facing = 0;
  task: Task = 'follow';
  /** Has had the wheel or the switch in hand since the last order. */
  gripped = false;
  /** The last point of the ways it passed. */
  at: RoutePoint = 'hallS';
  way: RouteStep[] = [];
  lookAt = 0;
  retryAt = 0;

  constructor(
    readonly id: string,
    readonly name: string,
    readonly aside: number,
    public position: Point3,
  ) {}
}

export class BotCrew {
  private walkers: Walker[] = [];
  private count = 0;

  constructor(private readonly round: FacilityRound) {}

  get all(): readonly Bot[] {
    return this.walkers;
  }
  has(id: string): boolean {
    return this.walkers.some((w) => w.id === id);
  }

  *players(): Iterable<RoundPlayer> {
    for (const { id, position, facing } of this.walkers) {
      yield { id, userId: id, position, facing, connected: true };
    }
  }

  add(humans: number): Bot | null {
    if (humans + this.walkers.length >= ROOM_CAPACITY_DEFAULT) return null;
    this.count += 1;
    const index = this.walkers.length;
    const bot = new Walker(
      `bot-${this.count}`,
      `Bot ${this.count}`,
      ASIDE[index % ASIDE.length]!,
      spawnCenter(LOBBY_POINTS.length - 1 - index, LOBBY_POINTS),
    );
    this.walkers.push(bot);
    return bot;
  }

  remove(id = this.walkers.at(-1)?.id): string | null {
    if (!id || !this.has(id)) return null;
    this.round.release(id);
    this.walkers = this.walkers.filter((w) => w.id !== id);
    return id;
  }

  /** To the start of a round, behind the players, or back to the lobby. */
  gather(place: 'round' | 'lobby', humans: number) {
    for (const [i, w] of this.walkers.entries()) {
      w.position =
        place === 'round'
          ? spawnCenter(humans + i, SPAWN_POINTS)
          : spawnCenter(LOBBY_POINTS.length - 1 - i, LOBBY_POINTS);
      Object.assign(w, { at: 'hallS', way: [], task: 'follow', gripped: false, state: 'idle' });
    }
  }

  order(task: Task) {
    if (!HOLDS[task]) {
      for (const w of this.walkers) this.tell(w, task);
      return;
    }
    // Whoever is at that place already, else the nearest one with nothing to hold.
    const wheel = WHEEL.includes(task);
    const same = this.walkers.find((w) => HOLDS[w.task] && WHEEL.includes(w.task) === wheel);
    const free = this.walkers.filter((w) => !HOLDS[w.task]);
    const [goal] = GOALS[task]!;
    const best =
      same ??
      free.sort((a, b) => wayLength(a.at, goal) - wayLength(b.at, goal))[0] ??
      this.walkers[0];
    if (best) this.tell(best, task);
  }

  private tell(w: Walker, task: Task) {
    this.round.hold(w.id, null);
    w.task = task;
    w.gripped = false;
    w.lookAt = w.retryAt = 0;
    const goal = GOALS[task];
    if (goal) this.head(w, goal[0]);
    else if (task === 'wait') w.way = w.way.slice(0, 1);
  }

  /** Never turns round in the middle of a doorway: first to the next point, then on from there. */
  private head(w: Walker, goal: RoutePoint) {
    const [next] = w.way;
    w.way = next ? [next, ...route(next.to, goal)] : route(w.at, goal);
  }

  /** `leader`: whoever they follow. */
  tick(now: number, elapsed: number, leader: RoundPlayer | undefined) {
    if (this.round.view.phase !== 'playing') return;
    for (const w of this.walkers) {
      if (w.task === 'follow' && leader && now >= w.lookAt) {
        w.lookAt = now + LOOK_MS;
        const { position: p } = leader;
        const metres = Math.hypot(p.x - w.position.x, p.y - w.position.y, p.z - w.position.z);
        if (metres < COMPANY) w.way = w.way.slice(0, 1);
        else this.head(w, nearestRoutePoint({ ...p, y: p.y - PLAYER_CENTER_Y }));
      }
      const arrived = this.walk(w, now, elapsed);
      if (arrived) this.work(w, now);
    }
  }

  /** One step along the way. True once there is nothing left to walk. */
  private walk(w: Walker, now: number, elapsed: number): boolean {
    const [step] = w.way;
    if (!step) {
      w.state = 'idle';
      return true;
    }
    const [x, z] = ROUTE_POINTS[step.to];
    const last = w.way.length === 1;
    // Side by side only where they stay, and where there is room.
    const goal = { x: x + (last ? w.aside * 0.8 : 0), z };
    const p = w.position;
    if (step.to === 'lift' && this.round.view.exit !== 'open') return this.stand(w);
    if (step.door && !this.mayPass(w, step.door, now)) return this.stand(w);
    const [dx, dz] = [goal.x - p.x, goal.z - p.z];
    const left = Math.hypot(dx, dz);
    if (left < NEAR) {
      w.at = step.to;
      w.way.shift();
      return false;
    }
    const feet = p.y - PLAYER_CENTER_Y;
    const pace = WALK_SPEED * footing(p.x, p.z, feet, dx, dz, false).speed * elapsed;
    const share = Math.min(1, pace / left);
    p.x += dx * share;
    p.z += dz * share;
    p.y = floorHeight(p.x, p.z, feet) + PLAYER_CENTER_Y;
    w.facing = Math.atan2(dx, dz);
    w.state = 'walk';
    return false;
  }

  private stand(w: Walker): false {
    w.state = 'idle';
    return false;
  }

  private mayPass(w: Walker, door: DoorId, now: number): boolean {
    const { view } = this.round;
    const d = DOORS[door];
    if (view.doors[door] === 'open' || Math.hypot(w.position.x - d.x, w.position.z - d.z) > 1.9) {
      return true;
    }
    if (now >= w.retryAt) {
      w.retryAt = now + RETRY_MS;
      this.round.interact(w.id, `door.${door}`, now);
    }
    return false;
  }

  private work(w: Walker, now: number) {
    const goal = GOALS[w.task];
    if (goal) w.facing = goal[1];
    const hold = HOLDS[w.task];
    if (!hold) return;
    if (this.round.pumps.holding(w.id) === hold) w.gripped = true;
    // Let go once it has been tried, and wait to be told again.
    else if (w.gripped) w.task = 'wait';
    else if (now >= w.retryAt) {
      w.retryAt = now + RETRY_MS;
      this.round.hold(w.id, hold);
    }
  }
}

function wayLength(from: RoutePoint, to: RoutePoint): number {
  let metres = 0;
  let [x, z] = ROUTE_POINTS[from] as readonly number[] as [number, number];
  for (const step of route(from, to)) {
    const [nx, nz] = ROUTE_POINTS[step.to];
    metres += Math.hypot(nx - x, nz - z);
    [x, z] = [nx, nz];
  }
  return metres;
}
