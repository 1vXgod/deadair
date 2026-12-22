import {
  EYE_OFFSET,
  MEDKIT_SPOTS,
  PLAYER_CENTER_Y,
  WORKER_SPOTS,
  type WallSpot,
} from '@deadair/shared';
import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import { type Group, MathUtils, Vector3 } from 'three';
import { useGameStore } from '../game-store';
import {
  buildForearm,
  buildHead,
  buildHelmet,
  buildShin,
  buildThigh,
  buildTorsoOnly,
  buildUpperArm,
} from '../worker-model';
import { blink } from './blink';
import { buildMedkit } from './first-aid';
import type { Kit } from './kit';
import { Lamp } from './Lamp';
import { Model } from './Model';

const view = () => useGameStore.getState().view;

const buildWhiteHelmet = (kit: Kit) => buildHelmet(kit, '#d9dde3');
/** Torn suit and a makeshift bandage on the right side of the belly. */
function buildWound(kit: Kit) {
  kit.box('dark', '#4a1a14', [0.17, 0.15, 0.02], [-0.11, 0.24, 0.135], { bevel: 0.006 });
  kit.box('dark', '#c9c2ae', [0.475, 0.09, 0.295], [0, 0.2, 0], { bevel: 0.02 });
}

/** The spots give the height of the chest. */
const CHEST = 0.62;
/** The eyes of someone who stands in front of them, above the floor. */
const EYES = PLAYER_CENTER_Y + EYE_OFFSET;
/** They look at whoever is this close (metres). */
const LOOK = 4.5;
const local = new Vector3();

function Slumped({ spot }: { spot: WallSpot }) {
  const whole = useRef<Group>(null);
  const torso = useRef<Group>(null);
  const head = useRef<Group>(null);
  const breath = useRef(0);
  useFrame(({ camera }, delta) => {
    const { worker, workerLife } = view();
    const alive = worker !== 'dead';
    // The weaker, the faster and shallower they breathe.
    const weak = worker === 'saved' ? 0 : 1 - workerLife;
    breath.current += delta * (alive ? 1.5 + weak * 2.6 : 0);
    const chest = alive ? Math.sin(breath.current) * (0.028 - weak * 0.012) : 0;
    if (torso.current) {
      torso.current.rotation.x = MathUtils.damp(torso.current.rotation.x, -0.2 + chest, 6, delta);
      torso.current.rotation.z = MathUtils.damp(
        torso.current.rotation.z,
        alive ? 0.03 : 0.16,
        2,
        delta,
      );
    }
    if (!head.current || !whole.current) return;
    whole.current.worldToLocal(local.copy(camera.position));
    const near = alive && local.length() < LOOK && Math.abs(local.y - (EYES - CHEST)) < 1;
    const yaw = near ? MathUtils.clamp(Math.atan2(local.x, local.z), -0.9, 0.9) : 0.12;
    // Up to the face of whoever stands there; else the head hangs.
    const pitch = near ? -0.12 + weak * 0.25 : alive ? 0.34 : 0.8;
    head.current.rotation.y = MathUtils.damp(head.current.rotation.y, yaw, 3, delta);
    head.current.rotation.x = MathUtils.damp(head.current.rotation.x, pitch + chest, 3, delta);
  });
  return (
    <group
      ref={whole}
      position={[spot.x, spot.y - CHEST, spot.z]}
      rotation={[0, spot.rotationY, 0]}
    >
      <group ref={torso} position={[0, 0.15, -0.1]} rotation={[-0.2, 0, 0.03]}>
        <Model build={buildTorsoOnly} />
        <Model build={buildWound} />
        <group ref={head} position={[0, 0.64, 0]} rotation={[0.34, 0.12, 0]}>
          <Model build={buildHead} />
        </group>
        {/* The left hand lies on the floor, the right one on the wound. */}
        <group position={[0.29, 0.52, 0]} rotation={[-0.22, 0, 0.3]}>
          <Model build={buildUpperArm} />
          <group position={[0, -0.28, 0]} rotation={[-0.55, 0, -0.1]}>
            <Model build={buildForearm} />
          </group>
        </group>
        <group position={[-0.29, 0.52, 0]} rotation={[-0.3, 0, -0.16]}>
          <Model build={buildUpperArm} />
          <group position={[0, -0.28, 0]} rotation={[-1.35, 0, 1.05]}>
            <Model build={buildForearm} />
          </group>
        </group>
        {/* A light on the vest, so that they can be found. It fades with them. */}
        <Lamp
          position={[0.13, 0.42, 0.158]}
          scale={0.75}
          color={() => {
            const { worker, workerLife } = view();
            if (worker === 'saved') return '#46ff8a';
            return workerLife > 0.35 ? '#ffb020' : '#ff2a1c';
          }}
          level={(time) => {
            const { worker, workerLife } = view();
            if (worker === 'dead') return 0;
            return worker === 'saved' ? 0.9 : blink(time, 0.6 + (1 - workerLife) * 1.6) * 1.2;
          }}
        />
      </group>
      {/* One leg straight, one drawn up. */}
      <group position={[-0.105, 0.15, 0]} rotation={[-1.64, -0.1, 0]}>
        <Model build={buildThigh} />
        <group position={[0, -0.41, 0]} rotation={[0.26, 0, 0]}>
          <Model build={buildShin} />
        </group>
      </group>
      <group position={[0.105, 0.15, 0]} rotation={[-2.3, 0.16, 0]}>
        <Model build={buildThigh} />
        <group position={[0, -0.41, 0]} rotation={[2.02, 0, 0]}>
          <Model build={buildShin} />
        </group>
      </group>
      <group position={[0.55, -0.05, 0.34]} rotation={[0.5, 0.7, -1.2]}>
        <Model build={buildWhiteHelmet} />
      </group>
    </group>
  );
}

/** The spot of a first-aid box at this very place: the medkit hasn't been moved yet. */
const boxAt = (x: number, y: number, z: number) =>
  MEDKIT_SPOTS.find((s) => Math.hypot(s.x - x, s.y - y, s.z - z) < 0.05);

/** In its box, on the floor, or open next to the worker it has saved. */
function Medkit({ worker }: { worker: WallSpot }) {
  const status = useGameStore((s) => s.view.medkit);
  const { x, y, z } = useGameStore((s) => s.view.medkitPosition);
  if (status === 'carried') return null;
  if (status === 'used') {
    return (
      <group position={[worker.x, worker.y - CHEST, worker.z]} rotation={[0, worker.rotationY, 0]}>
        <group position={[0.34, 0.075, 0.82]} rotation={[-Math.PI / 2, 0, 0.5]}>
          <Model build={buildMedkit} />
        </group>
      </group>
    );
  }
  const box = boxAt(x, y, z);
  return (
    <group position={[x, y, z]} rotation={[0, box?.rotationY ?? 0.6, 0]}>
      <group position={[0, box ? -0.045 : 0.01, box ? 0.01 : 0]}>
        <Model build={buildMedkit} />
      </group>
    </group>
  );
}

/** The one injured worker of a round, and the medkit that can save them. */
export function InjuredWorker() {
  const spot = useGameStore((s) =>
    s.view.phase === 'lobby' ? undefined : s.view.setup?.worker.spot,
  );
  if (spot === undefined) return null;
  const at = WORKER_SPOTS[spot]!;
  return (
    <>
      <Slumped key={spot} spot={at} />
      <Medkit worker={at} />
    </>
  );
}
