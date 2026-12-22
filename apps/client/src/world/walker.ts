import {
  ACCELERATION,
  atLadder,
  FALL,
  footing,
  GRAVITY,
  GROUND,
  JUMP_SPEED,
  LADDER_SPEED,
  LADDER_WELL,
  LOWER_FLOOR,
  maySprint,
  PLAYER_CENTER_Y,
  PLAYER_RADIUS,
  restStamina,
  spendStamina,
  SPRINT_SPEED,
  STAMINA,
  UPPER_FLOOR,
  WALK_SPEED,
  walkSpeed,
  type MovementState,
  type Point3,
  type Stamina,
} from '@deadair/shared';
import type { RapierCollider, useRapier } from '@react-three/rapier';
import { MathUtils, Vector3 } from 'three';

/**
 * How a player moves: walking, sprinting, stairs, jumping, falling, floating and the ladder. It
 * knows the physics world and the layout, but nothing about the screen, the keys or the network,
 * so `walker.test.ts` can run it through the real building against the server's rules.
 */

type World = ReturnType<typeof useRapier>['world'];
type Controller = ReturnType<World['createCharacterController']>;

/** Water deeper than this lifts the player, so the eyes stay above the surface. */
const FLOAT_DEPTH = 1.28;
/** How quickly the pace changes between walking and sprinting (per second). */
const PACE_EASE = 6;
/** Long frames (tab switches) count as this much, so that nobody gets through a wall. */
export const LONGEST_FRAME = 1 / 20;
/** The physics engine keeps this gap (metres) between the body and everything else. */
const SKIN = 0.02;
/** Downward speed on things that aren't part of the layout (crates), to stay in touch with them. */
const STICK = 1;
/** This close to its rest height (metres), someone stands on the floor and not on a thing on it. */
const ON_FLOOR = 0.06;
/** A floor this much lower or higher (metres) is a step to be followed, not an edge. */
const STEP = 0.3;

/** Where the middle of the body is while it holds on to the ladder. */
const HOLD_Z = LADDER_WELL.minZ + 0.13 + PLAYER_RADIUS + 0.06;
const HOLD_X = (LADDER_WELL.minX + LADDER_WELL.maxX) / 2;
/** After letting go, this long (seconds) until the hands catch the ladder again. */
const LET_GO = 0.7;
/** Metres between two rungs that can be heard. */
export const RUNG = 0.4;

export interface WalkInput {
  /** 1 forward, -1 back. */
  ahead: number;
  /** 1 right, -1 left. */
  aside: number;
  sprint: boolean;
  jump: boolean;
  /** Where the player looks: 0 is north (-z). */
  yaw: number;
}

export interface WalkerBody {
  /** How deep the feet are under water (metres). */
  depth: number;
  /** Carries something that takes both hands. */
  heavy: boolean;
  stamina: Stamina;
}

export function createController(world: World): Controller {
  const controller = world.createCharacterController(SKIN);
  controller.setUp({ x: 0, y: 1, z: 0 });
  controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
  controller.setMinSlopeSlideAngle((35 * Math.PI) / 180);
  controller.enableAutostep(0.35, 0.2, false);
  controller.enableSnapToGround(STEP);
  return controller;
}

/**
 * How high the feet of someone at (x, z) are: the body is round below, so it rolls over edges and
 * touches a slope beside its middle. Following this height exactly is what keeps the camera calm on
 * the stairs. `feet` tells the floors apart. Null where there is no floor within a step.
 */
export function restHeight(x: number, z: number, feet: number): number | null {
  const radius = PLAYER_RADIUS + SKIN;
  let rest: number | null = null;
  for (const g of GROUND) {
    const dx = x - MathUtils.clamp(x, g.minX, g.maxX);
    const dz = z - MathUtils.clamp(z, g.minZ, g.maxZ);
    if (dx * dx + dz * dz >= radius * radius) continue;
    const [low, high] = g.heights;
    let y: number;
    if (low === high) {
      y = low + Math.sqrt(radius * radius - dx * dx - dz * dz);
    } else {
      const [at, from, to, beside] =
        g.axis === 'x' ? [x, g.minX, g.maxX, dz] : [z, g.minZ, g.maxZ, dx];
      const slope = (high - low) / (to - from);
      const steep = Math.hypot(1, slope);
      const round = Math.sqrt(radius * radius - beside * beside);
      const touch = at + (round * slope) / steep;
      if (touch >= from && touch <= to) {
        y = low + slope * (at - from) + round * steep;
      } else {
        const end = touch < from ? from : to;
        if (Math.abs(at - end) >= round) continue;
        y = (end === from ? low : high) + Math.sqrt(round * round - (at - end) ** 2);
      }
    }
    y -= PLAYER_RADIUS;
    if (Math.abs(y - feet) > STEP) continue;
    if (rest === null || y > rest) rest = y;
  }
  return rest;
}

const forward = new Vector3();
const wish = new Vector3();

export class Walker {
  readonly velocity = new Vector3();
  grounded = false;
  floating = false;
  climbing = false;
  moving = false;
  sprinting = false;
  /** Metres per second really covered in the last step, on the level. */
  speed = 0;
  /** What just happened, for sounds and the camera. */
  jumped = false;
  /** Speed of the landing, 0 without one. */
  landed = 0;
  /** That landing hurt. */
  hurt = false;
  /** Climbed past a rung. */
  rung = false;
  /** Wanted to use the ladder with full hands. */
  handsFull = false;

  private pace = WALK_SPEED;
  private jumpHeld = false;
  private fallSpeed = 0;
  /** The highest the feet have been since they last stood. */
  private peak = -Infinity;
  /** Seconds of limping left. */
  private limp = 0;
  private catches = 0;
  private climbed = 0;

  constructor(
    private readonly controller: Controller,
    readonly collider: RapierCollider,
  ) {}

  get limping(): boolean {
    return this.limp > 0;
  }

  get state(): MovementState {
    if (this.climbing) return 'climb';
    if (!this.grounded) return this.velocity.y > 0 ? 'jump' : 'fall';
    if (!this.moving) return 'idle';
    return this.sprinting ? 'run' : 'walk';
  }

  /** The server put the player somewhere else. */
  reset() {
    this.velocity.set(0, 0, 0);
    this.climbing = false;
    this.peak = -Infinity;
    this.fallSpeed = 0;
  }

  /** One frame: the middle of the body goes from `at` to the returned place. */
  step(rawDelta: number, at: Point3, input: WalkInput, body: WalkerBody): Point3 {
    const delta = Math.min(rawDelta, LONGEST_FRAME);
    const { depth } = body;
    this.jumped = this.hurt = this.rung = this.handsFull = false;
    this.landed = 0;
    this.limp = Math.max(0, this.limp - delta);
    this.catches = Math.max(0, this.catches - delta);
    const wasFloating = this.floating;
    this.floating = depth > FLOAT_DEPTH;
    const jump = input.jump && !this.jumpHeld;
    this.jumpHeld = input.jump;

    forward.set(-Math.sin(input.yaw), 0, -Math.cos(input.yaw));
    wish.set(
      forward.x * input.ahead - forward.z * input.aside,
      0,
      forward.z * input.ahead + forward.x * input.aside,
    );
    this.moving = wish.lengthSq() > 0;
    if (this.moving) wish.normalize();

    if (this.climbing || this.wantsLadder(at, body)) {
      const next = this.climb(delta, at, jump, body);
      if (next) return next;
    }
    return this.walk(delta, at, { ...input, jump }, wasFloating, body);
  }

  private walk(
    delta: number,
    at: Point3,
    { sprint, jump }: WalkInput,
    wasFloating: boolean,
    { depth, heavy, stamina }: WalkerBody,
  ): Point3 {
    const v = this.velocity;
    const feet = at.y - PLAYER_CENTER_Y;
    // Knee-deep slows you down; waist-deep nearly halves your speed.
    const drag = MathUtils.lerp(1, 0.52, MathUtils.clamp((depth - 0.15) / 0.9, 0, 1));
    const { speed, stamina: strain } = footing(at.x, at.z, feet, wish.x, wish.z, heavy);
    this.sprinting = this.moving && sprint && maySprint(stamina, heavy) && !this.limping;
    if (this.sprinting) spendStamina(stamina, (delta * strain) / STAMINA.sprintSeconds);
    else restStamina(stamina, delta, !this.moving);
    // The pace eases, so running empty slows you down instead of stopping you.
    this.pace = MathUtils.damp(
      this.pace,
      this.sprinting ? SPRINT_SPEED : walkSpeed(stamina),
      PACE_EASE,
      delta,
    );
    wish.multiplyScalar(this.pace * drag * speed * (this.limping ? FALL.limpFactor : 1));

    const blend = 1 - Math.exp(-ACCELERATION * delta);
    v.x += (wish.x - v.x) * blend;
    v.z += (wish.z - v.z) * blend;

    const rest = this.grounded && !this.floating ? restHeight(at.x, at.z, feet) : null;
    const onFloor = rest !== null && Math.abs(feet - rest) < ON_FLOOR;

    // Gravity, buoyancy and jumping (one jump per press).
    if (this.floating) {
      v.y = MathUtils.damp(v.y, MathUtils.clamp((depth - FLOAT_DEPTH) * 4, -1, 1.6), 6, delta);
    } else if (this.grounded) {
      v.y = -STICK;
      if (jump && !this.limping) {
        v.y = JUMP_SPEED * (depth > 0.4 ? 0.7 : 1);
        spendStamina(stamina, STAMINA.jumpCost);
        this.jumped = true;
      }
    } else {
      v.y -= GRAVITY * delta;
    }

    const want = { x: v.x * delta, y: v.y * delta, z: v.z * delta };
    if (heavy) this.stopAtLadder(at, want);
    const follows = onFloor && !this.jumped;
    if (follows) {
      const there = restHeight(at.x + want.x, at.z + want.z, feet);
      if (there !== null) want.y = there - feet;
    }
    this.controller.computeColliderMovement(this.collider, want);
    const moved = this.controller.computedMovement();
    const rising = v.y > 0;
    const wasGrounded = this.grounded && !wasFloating;
    this.grounded = this.floating || (this.controller.computedGrounded() && !rising);
    // Bumped a ceiling while rising: start falling.
    if (rising && !this.floating && moved.y < v.y * delta * 0.5) v.y = 0;
    const next = { x: at.x + moved.x, y: at.y + moved.y, z: at.z + moved.z };
    this.speed = Math.hypot(moved.x, moved.z) / Math.max(delta, 1e-4);

    const height = next.y - PLAYER_CENTER_Y;
    if (follows && !this.grounded) {
      const there = restHeight(next.x, next.z, height);
      this.grounded = there !== null && Math.abs(there - height) < ON_FLOOR;
    }
    if (!this.grounded) {
      this.fallSpeed = Math.min(0, v.y);
      this.peak = Math.max(this.peak, feet, height);
      return next;
    }
    if (!wasGrounded && this.fallSpeed < -2) {
      this.landed = -this.fallSpeed;
      this.fallSpeed = 0;
    }
    if (this.peak - height >= FALL.hurtMetres) {
      this.limp = FALL.limpSeconds;
      this.hurt = true;
    }
    this.peak = height;
    return next;
  }

  // -------------------------------------------------------------------------
  // The ladder in the service shaft
  // -------------------------------------------------------------------------

  /** Over the edge at the top, or pushing against it from below. */
  private wantsLadder(at: Point3, { heavy }: WalkerBody): boolean {
    if (heavy || this.catches > 0 || !atLadder(at)) return false;
    if (!this.grounded) return this.velocity.y <= 0;
    return wish.z < -0.5 && at.z < HOLD_Z + 0.12 && Math.abs(at.x - HOLD_X) < 0.45;
  }

  private climb(delta: number, at: Point3, jump: boolean, body: WalkerBody): Point3 | null {
    const { depth, heavy, stamina } = body;
    const feet = at.y - PLAYER_CENTER_Y;
    if (jump || heavy || !atLadder(at, 0.3)) {
      this.climbing = false;
      this.catches = LET_GO;
      this.velocity.set(0, 0, 0);
      this.grounded = false;
      return null;
    }
    this.climbing = true;
    this.grounded = this.sprinting = false;
    restStamina(stamina, delta, !this.moving);
    // Towards the wall is up, away from it is down, wherever one looks.
    const push = Math.abs(wish.z) > 0.3 ? -Math.sign(wish.z) : 0;
    const pace =
      ((LADDER_SPEED * walkSpeed(stamina)) / WALK_SPEED) * (this.limping ? FALL.limpFactor : 1);
    const held = Math.abs(at.z - HOLD_Z) < 0.1;
    let up = held || feet < UPPER_FLOOR - 0.5 ? push * pace : 0;
    let z = MathUtils.damp(at.z, HOLD_Z, 9, delta) - at.z;
    if (push > 0 && feet >= UPPER_FLOOR + 0.03) {
      // Over the top and onto the floor.
      up = 0;
      z = -pace * delta;
    } else if (push > 0) {
      up = Math.min(up, (UPPER_FLOOR + 0.05 - feet) / delta);
    }
    const v = this.velocity;
    v.set(0, up, 0);
    const x = MathUtils.damp(at.x, HOLD_X, 5, delta) - at.x;
    this.controller.computeColliderMovement(this.collider, { x, y: up * delta, z });
    const moved = this.controller.computedMovement();
    const next = { x: at.x + moved.x, y: at.y + moved.y, z: at.z + moved.z };
    this.speed = 0;
    this.climbed += Math.abs(moved.y);
    if (this.climbed > RUNG) {
      this.climbed -= RUNG;
      this.rung = true;
    }
    const height = next.y - PLAYER_CENTER_Y;
    this.peak = height;
    this.fallSpeed = 0;
    // Standing again: at the bottom, in deep water, or on the floor above.
    const down = up < 0 && (this.controller.computedGrounded() || height < LOWER_FLOOR + 0.04);
    if (down || (up <= 0 && depth > FLOAT_DEPTH) || next.z < LADDER_WELL.minZ - 0.02) {
      this.climbing = false;
      this.grounded = true;
      v.set(0, 0, 0);
    }
    return next;
  }

  /** Nobody climbs with full hands: an edge that can't be walked over. */
  private stopAtLadder(at: Point3, want: Point3) {
    const { minX, maxX, minZ } = LADDER_WELL;
    const edge = minZ - 0.05;
    if (at.x < minX || at.x > maxX || at.z > edge + 0.1) return;
    if (at.y - PLAYER_CENTER_Y < UPPER_FLOOR - 1 || at.z + want.z <= edge) return;
    want.z = Math.max(0, edge - at.z);
    this.velocity.z = Math.min(0, this.velocity.z);
    this.handsFull = true;
  }
}
