import { EYE_OFFSET, FLASHLIGHT, type InteractableId } from '@deadair/shared';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { MathUtils, Vector3, type Group } from 'three';
import { audio } from './audio/engine';
import { createBeam, glow } from './facility/beam';
import { buildFuse } from './facility/fuse-model';
import type { Kit } from './facility/kit';
import { Model } from './facility/Model';
import { buildHandset } from './facility/radio-models';
import { useGameStore } from './game-store';
import { useTargetStore } from './hand-stores';
import { torchUsed } from './hud/torch-hint';
import { findTarget, type Target } from './interaction';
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

/** Finds the thing to use, and handles E (use, or charge), G (put down) and F (flashlight). */
export function Interactor({
  active,
  snapshot,
}: {
  active: boolean;
  snapshot: RefObject<PlayerSnapshot>;
}) {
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
  });

  useEffect(() => {
    if (!active) return;
    const down = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (event.code === 'KeyE') {
        const id: InteractableId | undefined = useTargetStore.getState().target?.id;
        const { offer } = useStationStore.getState();
        if (id) roomConnection.interact(id);
        else if (offer) roomConnection.charge(offer);
      } else if (event.code === 'KeyG') {
        roomConnection.dropFuse();
      } else if (event.code === 'KeyF') {
        audio.torchClick();
        roomConnection.setFlashlight(pressTorch());
        torchUsed();
      }
    };
    window.addEventListener('keydown', down);
    return () => {
      window.removeEventListener('keydown', down);
      useTargetStore.setState({ target: null });
    };
  }, [active]);
  return null;
}

/** The carried fuse and gloves, hanging from the camera with a little lag. */
export function CarriedFuse() {
  const mine = useGameStore((s) => s.view.fuse === 'carried' && s.view.fuseHolder !== '');
  const holder = useGameStore((s) => s.view.fuseHolder);
  const sessionId = useRoomStore((s) => s.sessionId);
  const group = useRef<Group>(null);
  const lift = useRef(0);
  const visible = mine && holder === sessionId;
  useFrame(({ camera, clock }, delta) => {
    const g = group.current;
    if (!g) return;
    lift.current = MathUtils.damp(lift.current, visible ? 1 : 0, 9, delta);
    g.visible = lift.current > 0.02;
    g.position.copy(camera.position);
    g.quaternion.slerp(camera.quaternion, 1 - Math.exp(-delta * 22));
    g.translateX(0.02);
    g.translateY(-0.33 - (1 - lift.current) * 0.4 + Math.sin(clock.elapsedTime * 1.6) * 0.004);
    g.translateZ(-0.52);
  });
  return (
    <group ref={group} visible={false}>
      <group rotation={[0.25, 0.12, 0.05]}>
        <Model build={buildFuse} shadow={false} />
      </group>
      <group position={[-0.17, -0.05, 0.02]} rotation={[0.2, 0.25, 0.35]}>
        <Model build={buildGlove} shadow={false} />
      </group>
      <group position={[0.18, -0.05, 0.02]} rotation={[0.2, -0.25, -0.35]}>
        <Model build={buildGlove} shadow={false} />
      </group>
    </group>
  );
}

/** The walkie-talkie comes up to the mouth while the channel is ours. */
export function RaisedRadio() {
  const mine = useGameStore((s) => s.view.radioSpeaker);
  const sessionId = useRoomStore((s) => s.sessionId);
  const group = useRef<Group>(null);
  const lift = useRef(0);
  const talking = mine !== '' && mine === sessionId;
  useFrame(({ camera, clock }, delta) => {
    const g = group.current;
    if (!g) return;
    lift.current = MathUtils.damp(lift.current, talking ? 1 : 0, 11, delta);
    g.visible = lift.current > 0.02;
    g.position.copy(camera.position);
    g.quaternion.slerp(camera.quaternion, 1 - Math.exp(-delta * 24));
    g.translateX(-0.2);
    g.translateY(-0.17 - (1 - lift.current) * 0.36 + Math.sin(clock.elapsedTime * 1.7) * 0.003);
    g.translateZ(-0.4);
  });
  return (
    <group ref={group} visible={false}>
      <group rotation={[-0.3, 2.75, 0.16]}>
        <Model build={buildHandset} shadow={false} />
      </group>
      <group position={[-0.02, -0.06, 0.03]} rotation={[0.55, 0.3, 0.2]} scale={0.8}>
        <Model build={buildGlove} shadow={false} />
      </group>
    </group>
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
