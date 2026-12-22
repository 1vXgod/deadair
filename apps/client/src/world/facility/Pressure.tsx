import { CLOCK_SPOTS, GAUGE, INTERACT_POINTS, LOWER_FLOOR, roomPowered } from '@deadair/shared';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { type Group, MathUtils } from 'three';
import { useT } from '../../i18n';
import { useGameStore, worldFx } from '../game-store';
import { formatClock } from '../hud/clock';
import { blink } from './blink';
import { Drawing, Plate } from './Drawing';
import type { Kit } from './kit';
import { Lamp } from './Lamp';
import { Model } from './Model';
import { ClockFace, gaugeAngle, gaugeDial } from './wall-art';

const view = () => useGameStore.getState().view;
const GREEN = '#46ff8a';
const AMBER = '#ffb020';
const RED = '#ff2a1c';

const pumpColor = () =>
  view().pump === 'running' ? GREEN : view().pump === 'standby' ? AMBER : RED;
const pumpLevel = (time: number) => (view().pump === 'noPower' ? blink(time, 0.7) * 0.6 : 1);

// ---------------------------------------------------------------------------
// In the pump room
// ---------------------------------------------------------------------------

function buildWheel(kit: Kit) {
  kit.ring('paint', '#b3261c', 0.34, 0.035, [0, 0, 0]);
  for (let i = 0; i < 3; i++)
    kit.box('paint', '#b3261c', [0.66, 0.045, 0.035], [0, 0, 0], {
      rotation: [0, 0, (i * Math.PI) / 3],
    });
  kit.cylinder('steel', '#8b9099', 0.07, 0.09, [0, 0, 0], { axis: 'z', sides: 12 });
  // One side is marked, so that everyone sees it turn.
  kit.box('paint', '#efe9da', [0.05, 0.12, 0.08], [0, 0.34, 0], { bevel: 0.01 });
}
function buildRotor(kit: Kit) {
  kit.cylinder('steel', '#a9afb9', 0.16, 0.12, [0, 0, 0], { axis: 'z', sides: 12 });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    kit.box('steel', '#8b9099', [0.14, 0.6, 0.05], [Math.sin(a) * 0.36, Math.cos(a) * 0.36, 0], {
      rotation: [0, 0, -a + 0.35],
    });
  }
}

/** Radians per second. */
const WHEEL_SPEED = 1.9;

function Valve() {
  const wheel = useRef<Group>(null);
  const speed = useRef(0);
  const p = INTERACT_POINTS['pump.valve'];
  useFrame((_, delta) => {
    const { way, until } = worldFx.wheel;
    const wanted = performance.now() < until ? way * WHEEL_SPEED : 0;
    speed.current = MathUtils.damp(speed.current, wanted, 9, delta);
    // Whoever stands there looks south: to the right is clockwise for them.
    if (wheel.current) wheel.current.rotation.z += speed.current * delta;
  });
  return (
    <>
      <group ref={wheel} position={[p.x, p.y, p.z]} rotation={[0, 0, 0.8]}>
        <Model build={buildWheel} />
      </group>
      <group position={[p.x, p.y + 0.27, p.z + 0.225]} rotation={[0, Math.PI, 0]}>
        <Lamp
          position={[0, 0, 0]}
          color={() => (view().valveEngaged ? GREEN : pumpColor())}
          level={(time) => (view().valveEngaged ? 1.3 : pumpLevel(time) * 0.6)}
          scale={1.6}
        />
      </group>
    </>
  );
}

function buildWheelLock(kit: Kit) {
  kit.box('steel', '#a9afb9', [0.04, 0.34, 0.04], [0, 0.16, 0], { bevel: 0.01 });
  kit.box('paint', '#e0a01e', [0.13, 0.07, 0.07], [0, 0.34, 0], { bevel: 0.016 });
}

/** Locks the wheel for whoever is the last one left. Until then it is sealed. */
function WheelLock() {
  const t = useT();
  const lever = useRef<Group>(null);
  const p = INTERACT_POINTS['pump.lever'];
  const locked = () => view().solo && view().valveEngaged;
  useFrame((_, delta) => {
    if (!lever.current) return;
    lever.current.rotation.x = MathUtils.damp(
      lever.current.rotation.x,
      locked() ? 2.3 : 0.4,
      12,
      delta,
    );
  });
  return (
    <group position={[p.x, p.y, p.z + 0.08]} rotation={[0, Math.PI, 0]}>
      <group ref={lever} position={[0, 0, 0.02]} rotation={[0.4, 0, 0]}>
        <Model build={buildWheelLock} />
      </group>
      <Plate
        text={t('sign.lever').toUpperCase()}
        size={[0.25, 0.06]}
        position={[0, -0.135, 0.004]}
      />
      <Lamp
        position={[0.09, 0.12, 0.004]}
        scale={0.9}
        color={() => (locked() ? GREEN : view().solo ? AMBER : RED)}
        level={(time) => (locked() ? 1 : view().solo ? blink(time, 1.5) : 0.25)}
      />
    </group>
  );
}

function Rotors() {
  const rotors = useRef<Group>(null);
  const speed = useRef(0);
  useFrame((_, delta) => {
    speed.current +=
      ((view().pump === 'running' ? 16 : 0) - speed.current) * Math.min(1, delta * 0.8);
    for (const r of rotors.current?.children ?? []) r.rotation.z -= speed.current * delta;
  });
  return (
    <group ref={rotors}>
      {[-1.7, 1.7].map((x) => (
        <group key={x} position={[x, LOWER_FLOOR + 1.4, 33.4 - 0.47]} rotation={[0, 0, x]}>
          <Model build={buildRotor} />
        </group>
      ))}
    </group>
  );
}

// ---------------------------------------------------------------------------
// In the switch room
// ---------------------------------------------------------------------------

function buildNeedle(kit: Kit) {
  kit.box('paint', '#c4261a', [0.02, 0.44, 0.012], [0, 0.13, 0], { bevel: 0.004 });
  kit.cylinder('dark', '#15171b', 0.045, 0.03, [0, 0, 0], { axis: 'z', sides: 18 });
}

/** The only gauge. The server tells its value to those who are in this room, and to nobody else. */
function Gauge() {
  const t = useT();
  const needle = useRef<Group>(null);
  const title = t('sign.pressure').toUpperCase();
  const map = useMemo(() => gaugeDial(title), [title]);
  /** What it showed last, for whoever comes back. */
  const value = useRef(0);
  useFrame(({ clock }, delta) => {
    value.current = worldFx.gauge ?? value.current;
    if (!needle.current) return;
    const shake = view().pump === 'running' ? 0.004 * Math.sin(clock.elapsedTime * 47) : 0;
    const wanted = -MathUtils.degToRad(gaugeAngle(value.current)) + shake;
    needle.current.rotation.z = MathUtils.damp(needle.current.rotation.z, wanted, 12, delta);
  });
  return (
    <group position={[GAUGE.x, GAUGE.y, GAUGE.z]} rotation={[0, GAUGE.rotationY, 0]}>
      <Drawing map={map} size={[0.92, 0.92]} round position={[0, 0, 0.086]} glow={0.2} />
      <group ref={needle} position={[0, 0, 0.105]}>
        <Model build={buildNeedle} />
      </group>
    </group>
  );
}

function buildPumpButton(kit: Kit) {
  kit.box('hazard', '#ffffff', [0.27, 0.27, 0.02], [0, 0, 0], { bevel: 0.006 });
  kit.cylinder('paint', '#1f7a43', 0.095, 0.07, [0, 0, 0.04], { axis: 'z', sides: 22 });
}

const HOLD_LAMPS = 5;

function PumpSwitch() {
  const p = INTERACT_POINTS['pump.panel'];
  return (
    <group position={[p.x - 0.012, p.y - 0.04, p.z]} rotation={[0, Math.PI / 2, 0]}>
      <Model build={buildPumpButton} />
      <Lamp
        position={[0, 0, 0.075]}
        scale={2}
        color={() => (view().panelEngaged ? GREEN : pumpColor())}
        level={(time) => (view().panelEngaged ? 1.3 : pumpLevel(time) * 0.5)}
      />
      {/* Somebody holds the wheel, one floor down. */}
      <Lamp
        position={[-0.23, 0, 0]}
        scale={1.5}
        color={() => (view().valveEngaged ? GREEN : RED)}
        level={() => (view().valveEngaged ? 1.2 : 0.1)}
      />
      {/* How long both have been held. */}
      {Array.from({ length: HOLD_LAMPS }, (_, i) => (
        <Lamp
          key={i}
          position={[(i - (HOLD_LAMPS - 1) / 2) * 0.11, 0.18, 0]}
          color={GREEN}
          level={() =>
            view().pump === 'running' || view().pumpProgress * HOLD_LAMPS > i + 0.01 ? 1.1 : 0.03
          }
        />
      ))}
    </group>
  );
}

// ---------------------------------------------------------------------------

function buildClock(kit: Kit) {
  kit.box('dark', '#1b1e23', [0.8, 0.34, 0.09], [0, 0, 0.045], { bevel: 0.02 });
}

/** The same time in both rooms, for players who have to agree on a moment. */
function WallClocks() {
  const face = useMemo(() => new ClockFace(), []);
  useEffect(() => () => face.texture.dispose(), [face]);
  useFrame(() => {
    const v = view();
    const powered = v.phase !== 'playing' || !v.powerCut || roomPowered(v, 'pump');
    face.show(powered ? formatClock(v.timeLeft) : '');
  });
  return CLOCK_SPOTS.map(({ x, y, z, rotationY }) => (
    <group key={x} position={[x, y, z]} rotation={[0, rotationY, 0]}>
      <Model build={buildClock} />
      <mesh position={[0, 0, 0.092]}>
        <planeGeometry args={[0.72, 0.28]} />
        <meshBasicMaterial map={face.texture} toneMapped={false} />
      </mesh>
    </group>
  ));
}

/** Task 2: wheel and lever downstairs, gauge and switch upstairs, a clock in both rooms. */
export function Pressure() {
  return (
    <>
      <Valve />
      <WheelLock />
      <Rotors />
      <Gauge />
      <PumpSwitch />
      <WallClocks />
    </>
  );
}
