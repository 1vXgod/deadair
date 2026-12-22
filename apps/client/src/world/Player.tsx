import {
  EYE_OFFSET,
  PLAYER_CENTER_Y as CENTER_Y,
  PLAYER_HALF_HEIGHT as HALF_HEIGHT,
  PLAYER_RADIUS as RADIUS,
  RESPAWN_Y,
  SPRINT_SPEED,
  type Notice,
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
import { MathUtils } from 'three';
import { Breathing } from './audio/breath';
import { audio } from './audio/engine';
import { STEP_VOLUME, stepSurface, STRIDE, waterDepth } from './audio/steps';
import { Eyes } from './eyes';
import { activeIncident, useGameStore } from './game-store';
import { roomConnection } from './net/room-store';
import { SPAWN_POSITION, type PlayerSnapshot } from './player-state';
import { carriesHeavy, myStamina } from './stamina';
import { createController, LONGEST_FRAME, Walker, type WalkInput } from './walker';

// Capsule: total height 1.8 m (2 × half-height + 2 × radius). Movement numbers are
// shared with the server, which validates every position this controller reports.

const MAX_PITCH = 1.5;
const BASE_LOOK_SPEED = 0.0022; // radians per pixel at sensitivity 1
/** Milliseconds before the same reminder appears again. */
const REMIND_MS = 4_000;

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

function walkInput(keys: ReadonlySet<string>, yaw: number): WalkInput {
  const held = (...codes: string[]) => (codes.some((code) => keys.has(code)) ? 1 : 0);
  return {
    ahead: held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown'),
    aside: held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft'),
    sprint: held('ShiftLeft', 'ShiftRight') === 1,
    jump: keys.has('Space'),
    yaw,
  };
}

/** Something only this player notices, worded like the notices of the server. */
function tell(notice: Notice) {
  useGameStore.setState((s) => ({ notice: { id: (s.notice?.id ?? 0) + 1, notice } }));
}

/** First-person capsule: keys in, camera and sound out. `Walker` does the moving. */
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
  const controller = useRef<ReturnType<typeof createController> | null>(null);
  const walker = useRef<Walker | null>(null);
  const eyes = useRef(new Eyes());
  const stride = useRef(0);
  const breathing = useRef(new Breathing());
  const bobAmount = useRef(0);
  const dip = useRef(0);
  const remindAt = useRef(0);
  useEffect(() => () => breathing.current.stop(), []);
  const look = useRef({ sensitivity: mouseSensitivity, active });
  useEffect(() => {
    look.current = { sensitivity: mouseSensitivity, active };
  }, [mouseSensitivity, active]);

  useEffect(() => {
    const made = createController(world);
    controller.current = made;
    return () => {
      world.removeCharacterController(made);
      controller.current = null;
      walker.current = null;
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
    if (!rb || !col || !controller.current) return;
    let walk = walker.current;
    if (!walk || walk.collider !== col) {
      walk = new Walker(controller.current, col);
      walker.current = walk;
    }
    const delta = Math.min(rawDelta, LONGEST_FRAME);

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
      walk.reset();
      eyes.current.reset();
    }

    const at = rb.translation();
    const next = walk.step(delta, at, walkInput(active ? keys.current : NO_KEYS, snapshot.yaw), {
      depth: waterDepth(at),
      heavy: carriesHeavy(useGameStore.getState().view, roomConnection.sessionId),
      stamina: myStamina,
    });
    if (next.y < RESPAWN_Y) {
      next.x = SPAWN_POSITION[0];
      next.y = SPAWN_POSITION[1] + CENTER_Y + 0.05;
      next.z = SPAWN_POSITION[2];
      walk.reset();
      eyes.current.reset();
    }
    rb.setNextKinematicTranslation(next);
    snapshot.position.set(next.x, next.y - CENTER_Y, next.z);
    snapshot.center.set(next.x, next.y, next.z);
    snapshot.facing = snapshot.yaw + Math.PI;
    snapshot.movement = walk.state;

    const { level, exhausted } = myStamina;
    breathing.current.update(
      delta,
      cinematic ? null : { level, exhausted, running: walk.sprinting },
      null,
    );

    // Footsteps follow the distance actually covered, so walls and water count.
    if (walk.jumped) audio.footstep(at, stepSurface(at), 0.7);
    if (walk.rung) audio.rung(next);
    if (walk.landed > 0) {
      dip.current = Math.min(0.16, walk.landed * 0.018);
      audio.footstep(next, stepSurface(next), 1);
    }
    if (walk.hurt) {
      dip.current = 0.42;
      audio.hardLanding(next);
      tell('fall.hurt');
    }
    const now = performance.now();
    if (walk.handsFull && now > remindAt.current) {
      remindAt.current = now + REMIND_MS;
      tell('ladder.fullHands');
    }
    if (walk.grounded && walk.speed > 0.6) {
      const before = Math.floor(stride.current);
      const gait = walk.sprinting ? 'run' : 'walk';
      stride.current += (walk.speed * delta) / STRIDE[gait];
      if (Math.floor(stride.current) !== before) {
        audio.footstep(next, stepSurface(next), STEP_VOLUME[gait]);
      }
    }

    if (cinematic) return;
    // Camera at eye height, with a little weight to it.
    const camera = state.camera;
    const calm = motionReduced ? 0 : 1;
    const wantedBob = walk.grounded ? Math.min(1, walk.speed / SPRINT_SPEED) * calm : 0;
    bobAmount.current = MathUtils.damp(bobAmount.current, wantedBob, 8, delta);
    dip.current = MathUtils.damp(dip.current, 0, walk.limping ? 5 : 9, delta);
    const phase = stride.current * Math.PI;
    const time = state.clock.elapsedTime;
    const shake =
      calm * (activeIncident('tremor') ? 0.022 : 0) +
      calm * (useGameStore.getState().view.generator === 'starting' ? 0.004 : 0);
    const swim = walk.floating ? Math.sin(time * 1.7) * 0.035 * calm : 0;
    // Every other step of a limp sinks a little.
    const limp = walk.limping ? Math.max(0, Math.sin(phase)) * 0.05 * bobAmount.current : 0;
    const sway = Math.cos(phase) * 0.022 * bobAmount.current;
    camera.position.set(
      next.x + Math.cos(snapshot.yaw) * sway + Math.sin(time * 71) * shake,
      next.y +
        EYE_OFFSET +
        eyes.current.step(delta, next.y, walk.grounded || walk.climbing) +
        Math.abs(Math.sin(phase)) * 0.055 * bobAmount.current -
        (dip.current + limp) * calm +
        swim +
        Math.sin(time * 83) * shake,
      next.z - Math.sin(snapshot.yaw) * sway,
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
