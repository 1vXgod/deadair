import { EYE_OFFSET, FLASHLIGHT, type HoldId } from '@deadair/shared';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react';
import { MathUtils, Vector3, type Group } from 'three';
import { audio } from './audio/engine';
import { createBeam, glow } from './facility/beam';
import { buildMedkit } from './facility/first-aid';
import { buildFuse } from './facility/fuse-model';
import type { Kit } from './facility/kit';
import { Model } from './facility/Model';
import { buildHandset } from './facility/radio-models';
import { useGameStore, worldFx } from './game-store';
import { useHoldStore, useTargetStore } from './hand-stores';
import { torchUsed } from './hud/torch-hint';
import { findTarget, holdTarget, type Target } from './interaction';
import { livePoses } from './net/live-poses';
import { roomConnection, useRoomStore } from './net/room-store';
import { useStationStore } from './net/station-store';
import { pressTorch, useTorchStore } from './net/torch-store';
import type { PlayerSnapshot } from './player-state';

function buildGlove(kit: Kit) {
  kit.box('dark', '#1b1e23', [0.1, 0.09, 0.15], [0, 0, 0], { bevel: 0.03 });
  kit.box('paint', '#d9601a', [0.12, 0.12, 0.26], [0, -0.01, 0.19], { bevel: 0.035 });
}

const forward = new Vector3();
const eye = new Vector3();

/** Tells the server which control is held, only when that changes. */
function setHold(next: HoldId | null) {
  const { holding } = useHoldStore.getState();
  if (next === holding) return;
  useHoldStore.setState({ holding: next });
  roomConnection.hold(next);
  // The wheel stops with the hands, not with the answer.
  if (worldFx.wheel.by === roomConnection.sessionId) worldFx.wheel.until = 0;
}

/** Finds the thing to use, and handles E (use, hold or charge), G (put down) and F (flashlight). */
export function Interactor({
  active,
  snapshot,
}: {
  active: boolean;
  snapshot: RefObject<PlayerSnapshot>;
}) {
  /** E went down on a control that is held, and is still down. */
  const gripping = useRef(false);
  useFrame(({ camera }) => {
    const { view } = useGameStore.getState();
    let target: Target | null = null;
    if (active && view.phase === 'playing') {
      const { center } = snapshot.current;
      eye.set(center.x, center.y + EYE_OFFSET, center.z);
      camera.getWorldDirection(forward);
      target = findTarget(view, roomConnection.sessionId, eye, forward);
    }
    const current = useTargetStore.getState().target;
    if (current?.id !== target?.id || current?.label !== target?.label) {
      useTargetStore.setState({ target });
    }
    if (gripping.current) setHold(holdTarget(target));
  });

  useEffect(() => {
    if (!active) return;
    const down = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (event.code === 'KeyE') {
        const { target } = useTargetStore.getState();
        const { offer } = useStationStore.getState();
        const held = holdTarget(target);
        if (held) {
          gripping.current = true;
          setHold(held);
        } else if (target?.id === 'worker') {
          // They are spoken to with the number keys.
        } else if (target) roomConnection.interact(target.id);
        else if (offer) roomConnection.charge(offer);
      } else if (event.code === 'KeyG') {
        roomConnection.drop();
      } else if (event.code === 'KeyF') {
        audio.torchClick();
        roomConnection.setFlashlight(pressTorch());
        torchUsed();
      }
    };
    const release = () => {
      gripping.current = false;
      setHold(null);
    };
    const up = (event: KeyboardEvent) => {
      if (event.code === 'KeyE') release();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', release);
      release();
      useTargetStore.setState({ target: null });
    };
  }, [active]);
  return null;
}

/** Something in the hands: hangs from the camera with a little lag, and comes up from below. */
function Held({
  shown,
  at: [x, y, z],
  children,
}: {
  shown: boolean;
  /** To the right of the eyes, above them, and behind them. */
  at: readonly [number, number, number];
  children: ReactNode;
}) {
  const group = useRef<Group>(null);
  const lift = useRef(0);
  useFrame(({ camera, clock }, delta) => {
    const g = group.current;
    if (!g) return;
    lift.current = MathUtils.damp(lift.current, shown ? 1 : 0, 10, delta);
    g.visible = lift.current > 0.02;
    g.position.copy(camera.position);
    g.quaternion.slerp(camera.quaternion, 1 - Math.exp(-delta * 23));
    g.translateX(x);
    g.translateY(y - (1 - lift.current) * 0.4 + Math.sin(clock.elapsedTime * 1.65) * 0.0035);
    g.translateZ(z);
  });
  return (
    <group ref={group} visible={false}>
      {children}
    </group>
  );
}

/** The fuse takes both hands, the medkit one. */
export function CarriedThings() {
  const sessionId = useRoomStore((s) => s.sessionId);
  const fuse = useGameStore((s) => s.view.fuse === 'carried' && s.view.fuseHolder === sessionId);
  const medkit = useGameStore(
    (s) => s.view.medkit === 'carried' && s.view.medkitHolder === sessionId,
  );
  return (
    <>
      <Held shown={fuse} at={[0.02, -0.33, -0.52]}>
        <group rotation={[0.25, 0.12, 0.05]}>
          <Model build={buildFuse} shadow={false} />
        </group>
        <group position={[-0.17, -0.05, 0.02]} rotation={[0.2, 0.25, 0.35]}>
          <Model build={buildGlove} shadow={false} />
        </group>
        <group position={[0.18, -0.05, 0.02]} rotation={[0.2, -0.25, -0.35]}>
          <Model build={buildGlove} shadow={false} />
        </group>
      </Held>
      <Held shown={medkit} at={[0.27, -0.36, -0.56]}>
        <group rotation={[0.08, -0.35, 0.04]}>
          <Model build={buildMedkit} shadow={false} />
        </group>
        <group position={[0.02, 0.15, 0.03]} rotation={[0.5, -0.2, 0]} scale={0.85}>
          <Model build={buildGlove} shadow={false} />
        </group>
      </Held>
    </>
  );
}

/** The walkie-talkie comes up to the mouth while the channel is ours. */
export function RaisedRadio() {
  const mine = useGameStore((s) => s.view.radioSpeaker);
  const sessionId = useRoomStore((s) => s.sessionId);
  return (
    <Held shown={mine !== '' && mine === sessionId} at={[-0.2, -0.17, -0.4]}>
      <group rotation={[-0.3, 2.75, 0.16]}>
        <Model build={buildHandset} shadow={false} />
      </group>
      <group position={[-0.02, -0.06, 0.03]} rotation={[0.55, 0.3, 0.2]} scale={0.8}>
        <Model build={buildGlove} shadow={false} />
      </group>
    </Held>
  );
}

/**
 * The light of the flashlights: ours plus those of the nearest team mates (`mates` of them). They
 * are always in the scene (at zero brightness when off), so switching one on never recompiles
 * shaders.
 */
export function Torches({ mates, calm }: { mates: number; calm: boolean }) {
  const camera = useThree((s) => s.camera);
  const lights = useMemo(
    () => ({
      own: createBeam(),
      others: Array.from({ length: mates }, createBeam),
    }),
    [mates],
  );
  useEffect(
    () => () => {
      for (const { light } of [lights.own, ...lights.others]) light.dispose();
    },
    [lights],
  );
  useFrame(({ clock }, delta) => {
    const { own, others } = lights;
    camera.getWorldDirection(forward);
    // Held next to the head, so that the light lands where we look even on something close.
    own.light.position.set(0.04, -0.07, 0).applyQuaternion(camera.quaternion).add(camera.position);
    // The beam trails the view a little, like a torch in the hand.
    const want = eye.copy(camera.position).addScaledVector(forward, 6);
    own.target.position.lerp(want, own.light.intensity > 0 ? 1 - Math.exp(-delta * 18) : 1);
    const { on, battery } = useTorchStore.getState();
    const { brightness } = FLASHLIGHT;
    own.light.intensity = on ? brightness * glow(battery / 100, clock.elapsedTime, 0, calm) : 0;

    const lit = [...livePoses.torches.values()]
      .filter((t) => t.glow > 0)
      .sort(
        (a, b) =>
          a.position.distanceToSquared(camera.position) -
          b.position.distanceToSquared(camera.position),
      );
    for (const [i, slot] of others.entries()) {
      const torch = lit[i];
      slot.light.intensity = brightness * (torch?.glow ?? 0);
      if (!torch) continue;
      slot.light.position.copy(torch.position);
      slot.target.position.copy(torch.position).addScaledVector(torch.direction, 6);
    }
  });
  return (
    <>
      {[lights.own, ...lights.others].map(({ light, target }) => (
        <group key={light.uuid}>
          <primitive object={light} />
          <primitive object={target} />
        </group>
      ))}
    </>
  );
}
