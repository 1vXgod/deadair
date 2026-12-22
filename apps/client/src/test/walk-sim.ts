import {
  floorHeight,
  freshStamina,
  NETWORK_TICK_HZ,
  PLAYER_CENTER_Y,
  PLAYER_HALF_HEIGHT,
  PLAYER_RADIUS,
  quantizePosition,
  roomAt,
  type Point3,
} from '@deadair/shared';
import type { RapierContext } from '@react-three/rapier';
import { createRequire } from 'node:module';
import { Euler, Quaternion } from 'three';
// The real rules of the server: what they refuse here would throw a player back in the game.
import { facilityMoveError, FacilityRound } from '../../../server/src/game/round';
import {
  createTrack,
  validateMove,
  type MoveRejection,
} from '../../../server/src/realtime/movement';
import { facilityBuilding } from '../world/facility/building';
import { createController, Walker, type WalkInput } from '../world/walker';

/**
 * One player in the real building without a screen: the physics engine, the walking code of the
 * game, and the server's checks 20 times a second.
 */

const here = createRequire(import.meta.url);
const inside = createRequire(here.resolve('@react-three/rapier/package.json'));
const RAPIER = inside('@dimforge/rapier3d-compat') as RapierContext['rapier'];
await RAPIER.init();

export const STILL: WalkInput = { ahead: 0, aside: 0, sprint: false, jump: false, yaw: 0 };

export interface Frame {
  at: Point3;
  feet: number;
  /** Metres per second in this frame, on the level and upwards. */
  speed: number;
  rise: number;
  state: Walker['state'];
}

export class WalkSim {
  readonly walker: Walker;
  readonly stamina = freshStamina();
  readonly frames: Frame[] = [];
  readonly refused: { reason: MoveRejection; at: Point3; to: Point3 }[] = [];
  heavy = false;
  /** Surface of the water. */
  water = -10;
  time = 0;
  readonly round: FacilityRound;
  private readonly world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  private readonly body;
  private readonly track;
  private sendAt = 0;

  constructor(
    [x, feet, z]: readonly [number, number, number],
    readonly fps = 60,
  ) {
    for (const { position, half, rotation } of facilityBuilding().colliders) {
      const q = new Quaternion().setFromEuler(new Euler(...(rotation ?? [0, 0, 0])));
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(...half)
          .setTranslation(...position)
          .setRotation(q),
      );
    }
    const start = { x, y: feet + PLAYER_CENTER_Y + 0.03, z };
    this.body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(start.x, start.y, start.z),
    );
    const capsule = RAPIER.ColliderDesc.capsule(PLAYER_HALF_HEIGHT, PLAYER_RADIUS);
    const collider = this.world.createCollider(capsule, this.body);
    this.walker = new Walker(createController(this.world), collider);
    this.track = createTrack(start, 0);
    this.round = new FacilityRound({
      players: () => [],
      events: {
        ...{ announce() {}, effect() {}, notice() {}, document() {} },
        ...{ panel() {}, screen() {}, gauge() {}, speech() {} },
      },
    });
    const { doors } = this.round.view;
    for (const id of Object.keys(doors) as (keyof typeof doors)[]) doors[id] = 'open';
    this.world.step();
    // Settle on the ground.
    for (let i = 0; i < 5; i++) this.step(STILL);
    this.frames.length = 0;
  }

  get at(): Point3 {
    const { x, y, z } = this.body.translation();
    return { x, y, z };
  }
  get feet() {
    return this.at.y - PLAYER_CENTER_Y;
  }
  get room() {
    return roomAt(this.at, 0.3);
  }

  step(input: WalkInput) {
    const delta = 1 / this.fps;
    const at = this.at;
    const depth = this.water - (at.y - PLAYER_CENTER_Y);
    const next = this.walker.step(delta, at, input, {
      depth,
      heavy: this.heavy,
      stamina: this.stamina,
    });
    this.body.setNextKinematicTranslation(next);
    this.world.timestep = delta;
    this.world.step();
    this.time += delta;
    this.frames.push({
      at: next,
      feet: next.y - PLAYER_CENTER_Y,
      speed: Math.hypot(next.x - at.x, next.z - at.z) / delta,
      rise: (next.y - at.y) / delta,
      state: this.walker.state,
    });
    this.sendAt -= delta;
    if (this.sendAt > 0) return;
    this.sendAt += 1 / NETWORK_TICK_HZ;
    const cm = (v: number) => quantizePosition(v) / 100;
    const to = { x: cm(next.x), y: cm(next.y), z: cm(next.z) };
    const result = validateMove(
      this.track,
      to,
      this.walker.state,
      this.time * 1000,
      (a, b) => facilityMoveError(this.round, a, b, this.heavy),
      this.heavy,
    );
    if (!result.ok)
      this.refused.push({ reason: result.reason, at: { ...this.track.position }, to });
  }

  wait(seconds: number, input: WalkInput = STILL) {
    for (let t = 0; t < seconds; t += 1 / this.fps) this.step(input);
  }

  /** Walks straight to each point in turn. Throws when it gets stuck on the way. */
  go(points: readonly (readonly [number, number])[], input: Partial<WalkInput> = {}) {
    for (const [x, z] of points) {
      let best = Infinity;
      let since = 0;
      for (;;) {
        const { at } = this;
        const [dx, dz] = [x - at.x, z - at.z];
        const left = Math.hypot(dx, dz);
        if (left < 0.12) break;
        if (left < best - 0.02) [best, since] = [left, this.time];
        if (this.time - since > 1.5) {
          const { x: ax, y: ay, z: az } = at;
          throw new Error(
            `Stuck at ${[ax, ay, az].map((n) => n.toFixed(2)).join(', ')} on the way to ${x}, ${z}`,
          );
        }
        this.step({ ...STILL, ahead: 1, yaw: Math.atan2(-dx, -dz), ...input });
      }
    }
  }

  /** How far the feet are from the floor of the layout. */
  gap(frame: Frame) {
    return frame.feet - floorHeight(frame.at.x, frame.at.z, frame.feet);
  }
}
