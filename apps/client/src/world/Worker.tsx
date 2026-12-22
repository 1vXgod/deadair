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
import type { TorchPose } from './net/live-poses';
import { RUNG } from './walker';

// A facility worker: hi-vis orange suit, hard hat, respirator, air pack. Faces +z,
// feet at y = 0, 1.8 m tall. Eight limbs move; everything else is one mesh per surface.

const SUIT = '#d9601a';
const SUIT_DARK = '#a84712';
const STRAP = '#22262d';
const GEAR = '#4b525d';
const BOOT = '#1b1e23';
/** Reflective tape: faintly visible even without a light on it. */
const TAPE = '#46504b';

function buildTorso(kit: Kit) {
  kit.box('paint', SUIT, [0.46, 0.5, 0.28], [0, 0.34, 0], { bevel: 0.07 });
  kit.box('paint', SUIT_DARK, [0.4, 0.22, 0.26], [0, 0.04, 0], { bevel: 0.06 });
  kit.box('dark', STRAP, [0.44, 0.07, 0.3], [0, 0.12, 0], { bevel: 0.015 });
  kit.box('steel', '#a9afb9', [0.08, 0.06, 0.02], [0, 0.12, 0.155], { bevel: 0.008 });
  for (const s of [-1, 1]) {
    kit.box('dark', STRAP, [0.055, 0.46, 0.3], [s * 0.14, 0.36, 0], { bevel: 0.012 });
    kit.box('dark', STRAP, [0.1, 0.12, 0.06], [s * 0.17, 0.08, 0.15], { bevel: 0.015 });
    kit.sphere('paint', SUIT, 0.115, [s * 0.255, 0.5, 0]);
  }
  kit.box('glow', TAPE, [0.465, 0.035, 0.285], [0, 0.26, 0], { bevel: 0.01 });
  // Air pack.
  kit.box('paint', GEAR, [0.34, 0.46, 0.14], [0, 0.36, -0.2], { bevel: 0.035 });
  for (const s of [-1, 1]) {
    kit.cylinder('paint', '#c9a227', 0.065, 0.42, [s * 0.085, 0.36, -0.31], { sides: 12 });
    kit.cylinder('steel', '#8b9099', 0.03, 0.06, [s * 0.085, 0.6, -0.31], { sides: 8 });
  }
  kit.box('dark', STRAP, [0.36, 0.05, 0.2], [0, 0.27, -0.27], { bevel: 0.01 });
  kit.cylinder('dark', STRAP, 0.07, 0.1, [0, 0.62, 0], { sides: 10 });
}

function buildHead(kit: Kit) {
  kit.sphere('dark', '#c79a7b', 0.125, [0, 0.12, 0]);
  kit.box('dark', '#2b3037', [0.2, 0.13, 0.12], [0, 0.05, 0.075], { bevel: 0.035 });
  for (const s of [-1, 1]) {
    kit.cylinder('paint', GEAR, 0.05, 0.05, [s * 0.09, 0.03, 0.13], { axis: 'z', sides: 12 });
  }
  kit.box('glow', '#16303a', [0.2, 0.07, 0.03], [0, 0.145, 0.115], { bevel: 0.012 });
}

function buildHelmet(kit: Kit, color: string) {
  kit.cylinder('paint', color, 0.165, 0.11, [0, 0.235, 0], { sides: 16, topRadius: 0.13 });
  kit.cylinder('paint', color, 0.13, 0.05, [0, 0.31, 0], { sides: 16, topRadius: 0.07 });
  kit.box('paint', color, [0.24, 0.025, 0.14], [0, 0.19, 0.13], { bevel: 0.01 });
  kit.box('paint', color, [0.04, 0.03, 0.26], [0, 0.325, 0], { bevel: 0.01 });
  kit.box('dark', STRAP, [0.08, 0.06, 0.05], [0, 0.245, 0.165], { bevel: 0.012 });
}

function buildUpperArm(kit: Kit) {
  kit.box('paint', SUIT, [0.13, 0.32, 0.14], [0, -0.14, 0], { bevel: 0.04 });
}
function buildForearm(kit: Kit) {
  kit.box('paint', SUIT, [0.115, 0.26, 0.12], [0, -0.12, 0], { bevel: 0.035 });
  kit.box('glow', TAPE, [0.12, 0.03, 0.125], [0, -0.18, 0], { bevel: 0.008 });
  kit.box('dark', BOOT, [0.105, 0.13, 0.13], [0, -0.3, 0.01], { bevel: 0.035 });
}
function buildThigh(kit: Kit) {
  kit.box('paint', SUIT, [0.175, 0.44, 0.19], [0, -0.2, 0], { bevel: 0.05 });
}
function buildShin(kit: Kit) {
  kit.box('paint', SUIT, [0.155, 0.36, 0.165], [0, -0.16, 0], { bevel: 0.045 });
  kit.box('glow', TAPE, [0.16, 0.035, 0.17], [0, -0.12, 0], { bevel: 0.008 });
  kit.box('dark', '#30353d', [0.13, 0.12, 0.05], [0, 0.02, 0.085], { bevel: 0.02 });
  kit.box('dark', BOOT, [0.17, 0.14, 0.3], [0, -0.37, 0.045], { bevel: 0.035 });
}

export interface WorkerPose {
  /** Metres per second, measured: along the floor, or up and down the ladder. */
  speed: number;
  state: MovementState;
}

export function Worker({
  color,
  pose,
  carrying = false,
  torch = false,
  beam,
  radio = false,
}: {
  color: string;
  pose: RefObject<WorkerPose>;
  carrying?: boolean;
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
  const phase = useRef(0);
  const effort = useRef(0);
  const build = useMemo(() => helmetBuilder(color), [color]);

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.1);
    const { speed, state: movement } = pose.current;
    const airborne = movement === 'jump' || movement === 'fall';
    const climbing = movement === 'climb';
    effort.current = MathUtils.damp(
      effort.current,
      climbing ? 0 : Math.min(1, speed / 5.8),
      9,
      delta,
    );
    const e = effort.current;
    // On the ladder one hand and one foot move per rung.
    if (climbing) phase.current += (delta * speed * Math.PI) / RUNG;
    else phase.current += delta * (speed > 0.2 ? 3.4 + speed * 1.55 : 0);
    const p = phase.current;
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
        // The hand on the other side of the foot that steps up.
        arm.rotation.x = -2.35 + s * 0.4;
        arm.rotation.z = -side * 0.1;
        elbow.rotation.x = -0.55 - s * 0.35;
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
