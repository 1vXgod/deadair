import { DOORS, EXIT_DOOR, SLIDING_DOORS, type DoorId, type DoorSpec } from '@deadair/shared';
import { useFrame } from '@react-three/fiber';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import { useEffect, useMemo, useRef } from 'react';
import { MeshBasicMaterial, type Group } from 'three';
import { useGameStore } from '../game-store';
import type { Kit } from './kit';
import { Model } from './Model';

const W = DOORS.generator.width / 2;
const H = DOORS.generator.height;

/** One leaf; its inner edge is at x = 0 and it slides towards -x. */
function buildLeaf(kit: Kit) {
  kit.box('paint', '#6c7480', [W, H, 0.13], [-W / 2, H / 2, 0], { bevel: 0.03 });
  for (const s of [-1, 1]) {
    kit.box('paint', '#7d8591', [W - 0.24, 0.9, 0.03], [-W / 2, 1.95, s * 0.075], { bevel: 0.012 });
    kit.box('paint', '#7d8591', [W - 0.24, 0.85, 0.03], [-W / 2, 0.98, s * 0.075], {
      bevel: 0.012,
    });
    kit.box('hazard', '#ffffff', [W - 0.04, 0.24, 0.02], [-W / 2, 0.32, s * 0.072], {
      bevel: 0.004,
    });
    kit.box('steel', '#a9afb9', [0.05, 0.62, 0.05], [-0.14, 1.32, s * 0.12], { bevel: 0.014 });
    for (const y of [0.52, 1.45, 2.45])
      kit.box('steel', '#4a4f58', [W - 0.06, 0.05, 0.03], [-W / 2, y, s * 0.08]);
  }
  kit.box('dark', '#15181c', [0.03, H, 0.14], [-0.012, H / 2, 0], { bevel: 0.004 });
}

const EW = EXIT_DOOR.width / 2;
const EH = EXIT_DOOR.height;

function buildBlastLeaf(kit: Kit) {
  kit.box('paint', '#59606b', [EW, EH, 0.34], [-EW / 2, EH / 2, 0], { bevel: 0.05 });
  for (const s of [-1, 1]) {
    kit.box('paint', '#6f7783', [EW - 0.3, 1.0, 0.06], [-EW / 2, 2.72, s * 0.19], { bevel: 0.03 });
    kit.box('paint', '#6f7783', [EW - 0.3, 0.9, 0.06], [-EW / 2, 1.55, s * 0.19], { bevel: 0.03 });
    kit.box('hazard', '#ffffff', [EW - 0.06, 0.5, 0.04], [-EW / 2, 0.55, s * 0.18], {
      bevel: 0.008,
    });
    for (const y of [0.9, 2.1, 3.3])
      kit.box('steel', '#8b9099', [EW - 0.08, 0.1, 0.1], [-EW / 2, y, s * 0.2], { bevel: 0.02 });
    for (const y of [1.2, 1.8, 2.4])
      kit.cylinder('steel', '#a9afb9', 0.05, 0.05, [-0.22, y, s * 0.22], { axis: 'z', sides: 8 });
  }
  kit.box('dark', '#15181c', [0.05, EH, 0.35], [-0.02, EH / 2, 0], { bevel: 0.006 });
}

/** Two sliding leaves. The collider goes as soon as the server says the door is open. */
function SlidingDoor({
  spec,
  open,
  build,
  speed,
  lamp,
}: {
  spec: DoorSpec;
  open: boolean;
  build: (kit: Kit) => void;
  speed: number;
  lamp: () => string;
}) {
  const left = useRef<Group>(null);
  const right = useRef<Group>(null);
  const travel = useRef(open ? 1 : 0);
  const material = useMemo(() => new MeshBasicMaterial({ toneMapped: false }), []);
  useEffect(() => () => material.dispose(), [material]);
  useFrame((_, delta) => {
    const step = delta * speed;
    travel.current = open ? Math.min(1, travel.current + step) : Math.max(0, travel.current - step);
    const t = travel.current;
    const offset = t * t * (3 - 2 * t) * (spec.width / 2 - 0.06);
    if (left.current) left.current.position.x = -offset;
    if (right.current) right.current.position.x = offset;
    material.color.set(lamp()).multiplyScalar(2.2);
  });
  const turn = spec.axis === 'x' ? Math.PI / 2 : 0;
  return (
    <group position={[spec.x, spec.y, spec.z]} rotation={[0, turn, 0]}>
      <group ref={left}>
        <Model build={build} />
      </group>
      <group ref={right} rotation={[0, 0, 0]}>
        <group rotation={[0, Math.PI, 0]}>
          <Model build={build} />
        </group>
      </group>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[0, spec.height + 0.14, s * 0.345]} material={material}>
          <boxGeometry args={[0.7, 0.07, 0.03]} />
        </mesh>
      ))}
      {!open && (
        <RigidBody type="fixed" colliders={false}>
          <CuboidCollider
            args={[spec.width / 2, spec.height / 2, 0.14]}
            position={[0, spec.height / 2, 0]}
          />
        </RigidBody>
      )}
    </group>
  );
}

function InteriorDoor({ id }: { id: DoorId }) {
  const status = useGameStore((s) => s.view.doors[id]);
  return (
    <SlidingDoor
      spec={DOORS[id]}
      open={status === 'open'}
      build={buildLeaf}
      speed={2.4}
      lamp={() =>
        status === 'locked'
          ? performance.now() % 400 < 200
            ? '#ff2a1c'
            : '#300'
          : status === 'open'
            ? '#46ff8a'
            : '#ffb020'
      }
    />
  );
}

const HATCH = DOORS.hatch;

/** The steel plate at the bottom of the service shaft; the bolt is on the shaft side (-z). */
function buildHatch(kit: Kit) {
  const { width: w, height: h } = HATCH;
  kit.box('paint', '#7a4038', [w + 0.06, h, 0.1], [0, h / 2, 0], { bevel: 0.02 });
  for (const s of [-1, 1]) {
    for (const y of [0.34, 1.02, 1.7]) {
      kit.box('steel', '#8b9099', [w - 0.04, 0.09, 0.03], [0, y, s * 0.06], { bevel: 0.01 });
    }
    kit.box('hazard', '#ffffff', [w - 0.02, 0.16, 0.02], [0, 0.12, s * 0.056], { bevel: 0.004 });
    kit.box('steel', '#a9afb9', [0.04, 0.34, 0.05], [w / 2 - 0.16, 1.36, s * 0.1], { bevel: 0.01 });
  }
  for (const x of [0.06, 0.4]) {
    kit.box('steel', '#4a4f58', [0.07, 0.13, 0.06], [x, 1.1, -0.09], { bevel: 0.01 });
  }
}
function buildBolt(kit: Kit) {
  kit.cylinder('steel', '#c3c8d0', 0.024, 0.62, [0.26, 1.1, -0.1], { axis: 'x', sides: 10 });
  kit.box('paint', '#e0a01e', [0.05, 0.13, 0.05], [0.16, 1.04, -0.12], { bevel: 0.01 });
}

/** Bolted at first. Whoever comes down the ladder slides the bolt back, then it stays open. */
function Hatch() {
  const open = useGameStore((s) => s.view.doors.hatch === 'open');
  const leaf = useRef<Group>(null);
  const bolt = useRef<Group>(null);
  const travel = useRef(open ? 1 : 0);
  useFrame((_, delta) => {
    const t = Math.min(1, Math.max(0, travel.current + (open ? delta : -delta * 2) * 0.9));
    travel.current = t;
    // First the bolt, then the plate slides into the wall.
    const slide = Math.max(0, (t - 0.3) / 0.7);
    if (bolt.current) bolt.current.position.x = -0.28 * Math.min(1, t / 0.25);
    if (leaf.current) leaf.current.position.x = -slide * slide * (3 - 2 * slide) * HATCH.width;
  });
  return (
    <group position={[HATCH.x, HATCH.y, HATCH.z]}>
      <group ref={leaf}>
        <Model build={buildHatch} />
        <group ref={bolt}>
          <Model build={buildBolt} />
        </group>
      </group>
      {!open && (
        <RigidBody type="fixed" colliders={false}>
          <CuboidCollider
            args={[HATCH.width / 2, HATCH.height / 2, 0.08]}
            position={[0, HATCH.height / 2, 0]}
          />
        </RigidBody>
      )}
    </group>
  );
}

export function Doors() {
  const exitOpen = useGameStore((s) => s.view.exit === 'open');
  return (
    <>
      {SLIDING_DOORS.map((id) => (
        <InteriorDoor key={id} id={id} />
      ))}
      <Hatch />
      <SlidingDoor
        spec={EXIT_DOOR}
        open={exitOpen}
        build={buildBlastLeaf}
        speed={0.5}
        lamp={() => (exitOpen ? '#46ff8a' : '#ff2a1c')}
      />
    </>
  );
}
