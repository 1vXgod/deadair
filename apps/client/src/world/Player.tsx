import {
  ACCELERATION,
  EYE_OFFSET,
  GRAVITY,
  JUMP_SPEED,
  maySprint,
  PLAYER_CENTER_Y as CENTER_Y,
  PLAYER_HALF_HEIGHT as HALF_HEIGHT,
  PLAYER_RADIUS as RADIUS,
  RESPAWN_Y,
  restStamina,
  spendStamina,
  SPRINT_SPEED,
  STAMINA,
  WALK_SPEED,
  walkSpeed,
} from '@deadair/shared';
import { useFrame, useThree } from '@react-three/fiber';
import {
  CapsuleCollider,
  RigidBody,
  useRapier,
  type RapierCollider,
  type RapierRigidBody,
} from '@react-three/rapier';
import { useEffect, useRef, type RefObject } from 'react';
import { MathUtils, Vector3 } from 'three';
import { Breathing } from './audio/breath';
import { audio } from './audio/engine';
import { STEP_VOLUME, stepSurface, STRIDE, waterDepth } from './audio/steps';
import { activeIncident, useGameStore } from './game-store';
import { roomConnection } from './net/room-store';
import { SPAWN_POSITION, type PlayerSnapshot } from './player-state';
import { carriesHeavy, myStamina } from './stamina';

// Capsule: total height 1.8 m (2 × half-height + 2 × radius). Movement numbers are
// shared with the server, which validates every position this controller reports.

const MAX_PITCH = 1.5;
const BASE_LOOK_SPEED = 0.0022; // radians per pixel at sensitivity 1
/** Water deeper than this lifts the player, so the eyes stay above the surface. */
const FLOAT_DEPTH = 1.28;
/** How quickly the pace changes between walking and sprinting (per second). */
const PACE_EASE = 6;

interface PlayerProps {
  keys: RefObject<Set<string>>;
  /** True while the pointer is locked and the game takes input. */
  active: boolean;
  /** Another camera is in charge (lobby); the body still exists and stands still. */
  cinematic: boolean;
  mouseSensitivity: number;
  motionReduced: boolean;
  /** Survives remounts (e.g. when graphics settings rebuild the canvas). */
  snapshot: RefObject<PlayerSnapshot>;
}

const INITIAL_BODY_POSITION: [number, number, number] = [
  SPAWN_POSITION[0],
  SPAWN_POSITION[1] + CENTER_Y + 0.05,
  SPAWN_POSITION[2],
];
const NO_KEYS: ReadonlySet<string> = new Set();

const forward = new Vector3();
const right = new Vector3();
const wish = new Vector3();

/** First-person capsule driven by Rapier's kinematic character controller. */
export function Player({
  keys,
  active,
  cinematic,
  mouseSensitivity,
  motionReduced,
  snapshot: snapshotRef,
}: PlayerProps) {
  const { world } = useRapier();
  const gl = useThree((state) => state.gl);
  const body = useRef<RapierRigidBody>(null);
  const collider = useRef<RapierCollider>(null);
  const controller = useRef<ReturnType<typeof world.createCharacterController> | null>(null);
  const velocity = useRef(new Vector3());
  const grounded = useRef(false);
  const fallSpeed = useRef(0);
  const jumpHeld = useRef(false);
  const stride = useRef(0);
  const pace = useRef<number>(WALK_SPEED);
  const breathing = useRef(new Breathing());
  const bobAmount = useRef(0);
  const dip = useRef(0);
  useEffect(() => () => breathing.current.stop(), []);
  const look = useRef({ sensitivity: mouseSensitivity, active });
  useEffect(() => {
    look.current = { sensitivity: mouseSensitivity, active };
  }, [mouseSensitivity, active]);

  useEffect(() => {
    const kcc = world.createCharacterController(0.02);
    kcc.setUp({ x: 0, y: 1, z: 0 });
    kcc.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    kcc.setMinSlopeSlideAngle((35 * Math.PI) / 180);
    kcc.enableAutostep(0.35, 0.2, false);
    kcc.enableSnapToGround(0.3);
    controller.current = kcc;
    return () => {
      world.removeCharacterController(kcc);
      controller.current = null;
    };
  }, [world]);

  // Resume from the last known position (the canvas is rebuilt when graphics settings change).
  useEffect(() => {
    const { x, y, z } = snapshotRef.current.position;
    body.current?.setTranslation({ x, y: y + CENTER_Y + 0.05, z }, true);
  }, [snapshotRef]);

  // Mouse look, only while the pointer is locked to the canvas.
  useEffect(() => {
    const snapshot = snapshotRef.current;
    const onMove = (event: MouseEvent) => {
      if (!look.current.active || document.pointerLockElement !== gl.domElement) return;
      const speed = BASE_LOOK_SPEED * look.current.sensitivity;
      snapshot.yaw -= event.movementX * speed;
      snapshot.pitch = MathUtils.clamp(
        snapshot.pitch + event.movementY * speed,
        -MAX_PITCH,
        MAX_PITCH,
      );
    };
    document.addEventListener('mousemove', onMove);
    return () => document.removeEventListener('mousemove', onMove);
  }, [gl, snapshotRef]);

  useFrame((state, rawDelta) => {
    const snapshot = snapshotRef.current;
    const rb = body.current;
    const col = collider.current;
    const kcc = controller.current;
    if (!rb || !col || !kcc) return;
    // Clamp long frames (tab switches) so the character never tunnels.
    const delta = Math.min(rawDelta, 1 / 20);
    const input = active ? keys.current : NO_KEYS;
    const v = velocity.current;

    // The server moved us (spawn, reconnection restore, or a rejected move).
    if (snapshot.teleport) {
      const t = snapshot.teleport;
      snapshot.teleport = null;
      // A new round starts facing the reactor.
      if (Math.hypot(t.x - snapshot.center.x, t.z - snapshot.center.z) > 4) {
        snapshot.yaw = 0;
        snapshot.pitch = 0;
      }
      rb.setTranslation({ x: t.x, y: t.y, z: t.z }, true);
      v.set(0, 0, 0);
    }

    const current = rb.translation();
    const depth = waterDepth(current);
    const floating = depth > FLOAT_DEPTH;
    // Knee-deep slows you down; waist-deep nearly halves your speed.
    const drag = MathUtils.lerp(1, 0.52, MathUtils.clamp((depth - 0.15) / 0.9, 0, 1));

    // Desired horizontal velocity relative to where the player looks.
    forward.set(-Math.sin(snapshot.yaw), 0, -Math.cos(snapshot.yaw));
    right.set(-forward.z, 0, forward.x);
    wish.set(0, 0, 0);
    if (input.has('KeyW') || input.has('ArrowUp')) wish.add(forward);
    if (input.has('KeyS') || input.has('ArrowDown')) wish.sub(forward);
    if (input.has('KeyD') || input.has('ArrowRight')) wish.add(right);
    if (input.has('KeyA') || input.has('ArrowLeft')) wish.sub(right);
    const moving = wish.lengthSq() > 0;
    const heavy = carriesHeavy(useGameStore.getState().view, roomConnection.sessionId);
    const sprinting =
      moving && (input.has('ShiftLeft') || input.has('ShiftRight')) && maySprint(myStamina, heavy);
    if (sprinting) spendStamina(myStamina, delta / STAMINA.sprintSeconds);
    else restStamina(myStamina, delta, !moving);
    // The pace eases, so running empty slows you down instead of stopping you.
    pace.current = MathUtils.damp(
      pace.current,
      sprinting ? SPRINT_SPEED : walkSpeed(myStamina),
      PACE_EASE,
      delta,
    );
    if (moving) wish.normalize().multiplyScalar(pace.current * drag);
    const { level, exhausted } = myStamina;
    breathing.current.update(
      delta,
      cinematic ? null : { level, exhausted, running: sprinting },
      null,
    );

    const blend = 1 - Math.exp(-ACCELERATION * delta);
    v.x += (wish.x - v.x) * blend;
    v.z += (wish.z - v.z) * blend;

    // Gravity, buoyancy and jumping (one jump per press).
    const jumpPressed = input.has('Space');
    if (floating) {
      v.y = MathUtils.damp(v.y, MathUtils.clamp((depth - FLOAT_DEPTH) * 4, -1, 1.6), 6, delta);
    } else if (grounded.current) {
      v.y = -1; // keep contact with the ground and slopes
      if (jumpPressed && !jumpHeld.current) {
        v.y = JUMP_SPEED * (depth > 0.4 ? 0.7 : 1);
        spendStamina(myStamina, STAMINA.jumpCost);
        audio.footstep(current, stepSurface(current), 0.7);
      }
    } else {
      v.y -= GRAVITY * delta;
    }
    jumpHeld.current = jumpPressed;

    kcc.computeColliderMovement(col, { x: v.x * delta, y: v.y * delta, z: v.z * delta });
    const movement = kcc.computedMovement();
    const wasRising = v.y > 0;
    const wasGrounded = grounded.current;
    grounded.current = floating || (kcc.computedGrounded() && !wasRising);
    if (!grounded.current) fallSpeed.current = Math.min(0, v.y);
    // Bumped a ceiling while rising: start falling.
    if (wasRising && !floating && movement.y < v.y * delta * 0.5) v.y = 0;
    if (grounded.current && !wasGrounded && fallSpeed.current < -2) {
      dip.current = Math.min(0.16, -fallSpeed.current * 0.018);
      audio.footstep(current, stepSurface(current), 1);
      fallSpeed.current = 0;
    }

    const next = {
      x: current.x + movement.x,
      y: current.y + movement.y,
      z: current.z + movement.z,
    };
    if (next.y < RESPAWN_Y) {
      next.x = SPAWN_POSITION[0];
      next.y = SPAWN_POSITION[1] + CENTER_Y + 0.05;
      next.z = SPAWN_POSITION[2];
      v.set(0, 0, 0);
    }
    rb.setNextKinematicTranslation(next);
    snapshot.position.set(next.x, next.y - CENTER_Y, next.z);
    snapshot.center.set(next.x, next.y, next.z);
    snapshot.facing = snapshot.yaw + Math.PI;
    snapshot.movement = grounded.current
      ? moving
        ? sprinting
          ? 'run'
          : 'walk'
        : 'idle'
      : v.y > 0
        ? 'jump'
        : 'fall';

    // Footsteps follow the distance actually covered, so walls and water count.
    const speed = Math.hypot(movement.x, movement.z) / Math.max(delta, 1e-4);
    if (grounded.current && speed > 0.6) {
      const before = Math.floor(stride.current);
      const gait = sprinting ? 'run' : 'walk';
      stride.current += (speed * delta) / STRIDE[gait];
      if (Math.floor(stride.current) !== before) {
        audio.footstep(next, stepSurface(next), STEP_VOLUME[gait]);
      }
    }

    if (cinematic) return;
    // Camera at eye height, with a little weight to it.
    const camera = state.camera;
    const calm = motionReduced ? 0 : 1;
    const wantedBob = grounded.current ? Math.min(1, speed / SPRINT_SPEED) * calm : 0;
    bobAmount.current = MathUtils.damp(bobAmount.current, wantedBob, 8, delta);
    dip.current = MathUtils.damp(dip.current, 0, 9, delta);
    const phase = stride.current * Math.PI;
    const time = state.clock.elapsedTime;
    const shake =
      calm * (activeIncident('tremor') ? 0.022 : 0) +
      calm * (useGameStore.getState().view.generator === 'starting' ? 0.004 : 0);
    const swim = floating ? Math.sin(time * 1.7) * 0.035 * calm : 0;
    camera.position.set(
      next.x + right.x * Math.cos(phase) * 0.022 * bobAmount.current + Math.sin(time * 71) * shake,
      next.y +
        EYE_OFFSET +
        Math.abs(Math.sin(phase)) * 0.055 * bobAmount.current -
        dip.current * calm +
        swim +
        Math.sin(time * 83) * shake,
      next.z + right.z * Math.cos(phase) * 0.022 * bobAmount.current,
    );
    camera.rotation.order = 'YXZ';
    camera.rotation.set(
      -snapshot.pitch,
      snapshot.yaw,
      Math.cos(phase) * 0.0035 * bobAmount.current + Math.sin(time * 57) * shake * 0.35,
    );
  });

  return (
    <RigidBody
      ref={body}
      type="kinematicPosition"
      colliders={false}
      position={INITIAL_BODY_POSITION}
      enabledRotations={[false, false, false]}
    >
      <CapsuleCollider ref={collider} args={[HALF_HEIGHT, RADIUS]} />
    </RigidBody>
  );
}
