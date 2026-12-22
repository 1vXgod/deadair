import type { MovementState } from '@deadair/shared';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef, type RefObject } from 'react';
import { MathUtils, type Group } from 'three';
import { buildFuse } from './facility/fuse-model';
import type { Kit } from './facility/kit';
import { Model } from './facility/Model';
import { buildHandset } from './facility/radio-models';
import { buildTorch, buildTorchGlass } from './facility/torch-model';
import { TorchBeam } from './facility/TorchBeam';
import { buildMedkit } from './facility/first-aid';
import type { TorchPose } from './net/live-poses';
import {
  buildForearm,
  buildHead,
  buildHelmet,
  buildShin,
  buildThigh,
  buildTorso,
  buildUpperArm,
} from './worker-model';

// A facility worker: hi-vis orange suit, hard hat, respirator, air pack. Faces +z,
// feet at y = 0, 1.8 m tall. Eight limbs move; everything else is one mesh per surface.

export interface WorkerPose {
  /** Metres per second, measured: along the floor, or up and down the ladder. */
  speed: number;
  state: MovementState;
  /** Steps taken so far (Feet.taken): a boot lands at every whole number. */
  steps: number;
}

export function Worker({
  color,
  pose,
  carrying = false,
  medkit = false,
  torch = false,
  beam,
  radio = false,
}: {
  color: string;
  pose: RefObject<WorkerPose>;
  carrying?: boolean;
  /** A medkit on the belt. */
  medkit?: boolean;
  /** A flashlight in the hand, switched on. */
  torch?: boolean;
  /** How bright it is; gets to know where it points. */
  beam?: RefObject<TorchPose>;
  /** Talking on the walkie-talkie: held to the face. */
  radio?: boolean;
}) {
  const hips = useRef<Group>(null);
  const head = useRef<Group>(null);
  const arms = useRef<(Group | null)[]>([]);
  const elbows = useRef<(Group | null)[]>([]);
  const legs = useRef<(Group | null)[]>([]);
  const knees = useRef<(Group | null)[]>([]);
  const effort = useRef(0);
  const build = useMemo(() => helmetBuilder(color), [color]);

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.1);
    const { speed, state: movement, steps } = pose.current;
    const airborne = movement === 'jump' || movement === 'fall';
    const climbing = movement === 'climb';
    effort.current = MathUtils.damp(
      effort.current,
      climbing ? 0 : Math.min(1, speed / 5.8),
      9,
      delta,
    );
    const e = effort.current;
    // One leg is furthest forward, or highest on the ladder, exactly when its step is heard.
    const p = (steps + 0.5) * Math.PI;
    const t = state.clock.elapsedTime;
    const swing = Math.min(1, e * 1.7) * 0.72;
    if (hips.current) {
      hips.current.position.y = 0.86 + Math.abs(Math.cos(p)) * 0.045 * e - 0.02 * e;
      hips.current.rotation.x = e * 0.17;
      hips.current.rotation.z = Math.sin(p) * 0.025 * e;
    }
    if (head.current) {
      head.current.rotation.x = -e * 0.13 + Math.sin(t * 1.4) * 0.015;
      head.current.rotation.y = Math.sin(t * 0.6) * 0.12 * (1 - e);
    }
    for (const [i, side] of [-1, 1].entries()) {
      const s = Math.sin(p + (side > 0 ? Math.PI : 0));
      const leg = legs.current[i];
      const knee = knees.current[i];
      if (leg) {
        leg.rotation.x = climbing
          ? -0.75 - s * 0.45
          : airborne
            ? side > 0
              ? -0.65
              : 0.1
            : -s * swing;
      }
      if (knee) {
        knee.rotation.x = climbing
          ? 1 + s * 0.5
          : airborne
            ? 0.8
            : Math.max(0, Math.cos(p + (side > 0 ? 0 : Math.PI))) * swing * 1.45;
      }
      const arm = arms.current[i];
      const elbow = elbows.current[i];
      if (!arm || !elbow) continue;
      if (climbing) {
        // The hands take hold halfway between two boots.
        const h = Math.cos(p + (side > 0 ? Math.PI : 0));
        arm.rotation.x = -2.35 + h * 0.4;
        arm.rotation.z = -side * 0.1;
        elbow.rotation.x = -0.55 - h * 0.35;
      } else if (carrying) {
        arm.rotation.x = -0.72 + s * 0.04;
        arm.rotation.z = -side * 0.12;
        elbow.rotation.x = -0.95;
      } else if (radio && side > 0) {
        arm.rotation.x = -0.95;
        arm.rotation.z = -0.3;
        elbow.rotation.x = -1.95;
      } else if (torch && side < 0) {
        arm.rotation.x = -0.6 + s * 0.08;
        arm.rotation.z = 0;
        elbow.rotation.x = -0.9;
      } else {
        arm.rotation.x = airborne ? -0.5 : s * swing * 0.85;
        arm.rotation.z = side * (0.07 + 0.012 * Math.sin(t * 1.4));
        elbow.rotation.x = -0.22 - e * 0.75;
      }
    }
  });

  const flashlight = torch && (
    <>
      <Model build={buildTorch} shadow={false} />
      <Model build={buildTorchGlass} shadow={false} />
      {beam && <TorchBeam pose={beam} />}
    </>
  );
  return (
    <group>
      <group ref={hips} position={[0, 0.86, 0]}>
        <Model build={buildTorso} />
        {!radio && (
          // Clipped to the left shoulder strap.
          <group position={[0.14, 0.43, 0.165]} rotation={[0, 0, -0.12]} scale={0.85}>
            <Model build={buildHandset} shadow={false} />
          </group>
        )}
        <group ref={head} position={[0, 0.64, 0]}>
          <Model build={buildHead} />
          <Model build={build} />
        </group>
        {[-1, 1].map((side, i) => (
          <group
            key={side}
            position={[side * 0.29, 0.52, 0]}
            ref={(node) => {
              arms.current[i] = node;
            }}
          >
            <Model build={buildUpperArm} />
            <group
              position={[0, -0.28, 0]}
              ref={(node) => {
                elbows.current[i] = node;
              }}
            >
              <Model build={buildForearm} />
              {radio && !carrying && side > 0 && (
                <group position={[0, -0.34, 0.06]} rotation={[Math.PI, 0, 0]}>
                  <Model build={buildHandset} shadow={false} />
                </group>
              )}
              {flashlight && !carrying && side < 0 && (
                <group position={[0, -0.32, 0.03]} rotation={[Math.PI / 2, 0, 0]}>
                  {flashlight}
                </group>
              )}
            </group>
          </group>
        ))}
        {medkit && (
          <group position={[-0.32, -0.04, 0]} rotation={[0, -Math.PI / 2, 0]}>
            <Model build={buildMedkit} />
          </group>
        )}
        {carrying && (
          <group position={[0, 0.22, 0.46]}>
            <Model build={buildFuse} />
          </group>
        )}
        {flashlight && carrying && (
          // Both hands are full: clipped to the right shoulder strap.
          <group position={[-0.15, 0.47, 0.17]} rotation={[0.05, 0, 0]}>
            {flashlight}
          </group>
        )}
      </group>
      {[-1, 1].map((side, i) => (
        <group
          key={side}
          position={[side * 0.105, 0.86, 0]}
          ref={(node) => {
            legs.current[i] = node;
          }}
        >
          <Model build={buildThigh} />
          <group
            position={[0, -0.41, 0]}
            ref={(node) => {
              knees.current[i] = node;
            }}
          >
            <Model build={buildShin} />
          </group>
        </group>
      ))}
    </group>
  );
}

/** One builder per helmet colour, so the shared model cache can hold it. */
const helmets = new Map<string, (kit: Kit) => void>();
function helmetBuilder(color: string) {
  let build = helmets.get(color);
  if (!build) {
    build = (kit) => buildHelmet(kit, color);
    helmets.set(color, build);
  }
  return build;
}
