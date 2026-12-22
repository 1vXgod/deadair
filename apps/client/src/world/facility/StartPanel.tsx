import {
  INTERACT_POINTS,
  START_BUTTONS,
  SWITCH_COLORS,
  type ButtonColor,
  type CableColor,
  type InteractableId,
  type SwitchColor,
} from '@deadair/shared';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { CanvasTexture, type Group, MathUtils, MeshStandardMaterial, SRGBColorSpace } from 'three';
import { useT } from '../../i18n';
import { COLOR_HEX, drawShape } from '../color-shapes';
import { useGameStore, worldFx } from '../game-store';
import { blink } from './blink';
import { Drawing, Plate } from './Drawing';
import type { Kit } from './kit';
import { Lamp } from './Lamp';
import { Model } from './Model';
import {
  buttonCap,
  cableX,
  fuelAngle,
  fuelDial,
  MACHINE_FACE,
  machineFace,
  ON_OFF_FACE,
  onOffPlate,
  SLOT_X,
} from './wall-art';

const view = () => useGameStore.getState().view;

/** The front of the main switchboard. Children: +x along it, +z out of it. */
const BOARD_X = 34.07;
function OnBoard({ y, z, children }: { y: number; z: number; children: ReactNode }) {
  return (
    <group position={[BOARD_X, y, z]} rotation={[0, -Math.PI / 2, 0]}>
      {children}
    </group>
  );
}

const statusColor = () =>
  view().generator === 'tripped'
    ? '#ff2a1c'
    : view().generator === 'running'
      ? '#46ff8a'
      : '#ffb020';

// ---------------------------------------------------------------------------
// With the start-up sheet: three switches
// ---------------------------------------------------------------------------

function buildLever(kit: Kit) {
  kit.box('steel', '#a9afb9', [0.05, 0.3, 0.05], [0, 0.13, 0.05], { bevel: 0.012 });
}
function buildLeverBase(kit: Kit) {
  kit.box('paint', '#b9bec8', [0.4, 0.62, 0.05], [0, 0, 0], { bevel: 0.014 });
  kit.box('dark', '#15181c', [0.12, 0.4, 0.02], [0, -0.02, 0.03], { bevel: 0.004 });
}

const SWITCH_THROW_MS = 520;

/** The shape that belongs to the colour, bright on black. */
function shapeTexture(color: SwitchColor): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#101317';
  c.fillRect(0, 0, 128, 128);
  drawShape(c, color, 64, 64, 92, COLOR_HEX[color], '#ffffff');
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function GeneratorSwitch({ color }: { color: SwitchColor }) {
  const lever = useRef<Group>(null);
  const p = INTERACT_POINTS[`generator.${color}`];
  const tag = useMemo(() => shapeTexture(color), [color]);
  const handle = useMemo(
    () =>
      new MeshStandardMaterial({
        color: COLOR_HEX[color],
        roughness: 0.35,
        emissive: COLOR_HEX[color],
        emissiveIntensity: 0.25,
      }),
    [color],
  );
  useEffect(() => () => handle.dispose(), [handle]);
  useFrame(() => {
    const age = performance.now() - worldFx.switches[color];
    // Down fast, back up slowly.
    const t = age < 120 ? age / 120 : 1 - Math.min(1, (age - 120) / (SWITCH_THROW_MS - 120));
    if (lever.current) lever.current.rotation.x = MathUtils.lerp(0.35, 2.3, Math.max(0, t));
    handle.emissiveIntensity = age < SWITCH_THROW_MS ? 1.6 : 0.3;
  });
  return (
    <OnBoard y={p.y} z={p.z}>
      <Model build={buildLeverBase} />
      {/* Under the lever, lit from inside like the lamps next to it. */}
      <Drawing map={tag} size={[0.25, 0.25]} position={[0, -0.46, 0.036]} glow={0.55} />
      <group ref={lever} position={[0, -0.02, 0.04]}>
        <Model build={buildLever} />
        <mesh position={[0, 0.3, 0.05]} material={handle} castShadow>
          <boxGeometry args={[0.2, 0.11, 0.1]} />
        </mesh>
      </group>
      <Lamp
        position={[0, 0.24, 0.035]}
        color={COLOR_HEX[color]}
        scale={1.3}
        level={(time) => {
          const g = view().generator;
          if (performance.now() - worldFx.switches[color] < SWITCH_THROW_MS) return 1.4;
          return g === 'ready' ? 0.35 + 0.25 * Math.sin(time * 3) : g === 'running' ? 0.8 : 0;
        }}
      />
    </OnBoard>
  );
}

function Switches() {
  return (
    <>
      {SWITCH_COLORS.map((color) => (
        <GeneratorSwitch key={color} color={color} />
      ))}
      {/* How many switches of the sequence are in: never whether they are right. */}
      {[0, 1, 2, 3].map((i) => (
        <OnBoard key={i} y={1.83} z={0.9 + i * 0.3}>
          <Lamp
            position={[0, 0, 0]}
            scale={1.5}
            color={statusColor}
            level={(time) => {
              const v = view();
              if (v.generator === 'tripped') return blink(time, 5);
              if (v.generator === 'running') return 1;
              if (v.generator === 'starting') return blink(time + i * 0.1, 4);
              return i < v.generatorProgress ? 1.2 : 0.04;
            }}
          />
        </OnBoard>
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------
// With the manual: the machine's face, fuel, cooling and a start button
// ---------------------------------------------------------------------------

function buildClamps(kit: Kit) {
  for (const y of [0.155, -0.045]) {
    kit.box('dark', '#1b1e23', [0.82, 0.026, 0.05], [cableX(2), y, 0.025], { bevel: 0.006 });
  }
}

/** Right under a lamp, pure white looks like a light. */
const SHEATH = { ...COLOR_HEX, white: '#a9acb1' };

function Cable({ place, color }: { place: number; color: CableColor }) {
  return (
    <mesh position={[cableX(place), 0.055, 0.034]} castShadow>
      <cylinderGeometry args={[0.024, 0.024, 0.2, 12]} />
      <meshStandardMaterial
        color={SHEATH[color]}
        roughness={0.45}
        emissive={SHEATH[color]}
        emissiveIntensity={0.08}
      />
    </mesh>
  );
}

function MachineFace() {
  const t = useT();
  const machine = useGameStore((s) => s.view.setup?.machine);
  const word = t('sign.serial').toUpperCase();
  const map = useMemo(() => machine && machineFace(machine, word), [machine, word]);
  if (!machine || !map) return null;
  return (
    <OnBoard y={1.7} z={1.36}>
      <Drawing map={map} size={MACHINE_FACE} position={[0, 0, 0.004]} glow={0.14} />
      <Model build={buildClamps} />
      {machine.cables.map((color, i) => (
        <Cable key={i} place={i} color={color} />
      ))}
    </OnBoard>
  );
}

function buildKnob(kit: Kit) {
  kit.cylinder('dark', '#23272e', 0.082, 0.07, [0, 0, 0.04], { axis: 'z', sides: 20 });
  // Only one end points at a number, and that end is white.
  kit.box('paint', '#d9421f', [0.03, 0.1, 0.036], [0, 0.03, 0.09], { bevel: 0.008 });
  kit.box('paint', '#e4e7ec', [0.03, 0.04, 0.036], [0, 0.1, 0.09], { bevel: 0.008 });
}

function FuelValve() {
  const t = useT();
  const p = INTERACT_POINTS['generator.fuel'];
  const knob = useRef<Group>(null);
  const map = useMemo(() => fuelDial(), []);
  useFrame((_, delta) => {
    if (!knob.current) return;
    const wanted = -MathUtils.degToRad(fuelAngle(view().fuel));
    knob.current.rotation.z = MathUtils.damp(knob.current.rotation.z, wanted, 14, delta);
  });
  return (
    <OnBoard y={p.y} z={p.z}>
      <Plate text={t('sign.fuel').toUpperCase()} size={[0.4, 0.075]} position={[0, 0.265, 0.004]} />
      <Drawing map={map} size={[0.42, 0.42]} round position={[0, 0, 0.004]} glow={0.14} />
      <group ref={knob}>
        <Model build={buildKnob} />
      </group>
    </OnBoard>
  );
}

function buildCoolingLever(kit: Kit) {
  kit.box('steel', '#a9afb9', [0.036, 0.2, 0.036], [0, 0.09, 0], { bevel: 0.008 });
  kit.sphere('paint', '#2c72e8', 0.042, [0, 0.21, 0]);
}

function CoolingLever() {
  const t = useT();
  const p = INTERACT_POINTS['generator.cooling'];
  const lever = useRef<Group>(null);
  const [on, off] = [t('sign.on').toUpperCase(), t('sign.off').toUpperCase()];
  const map = useMemo(() => onOffPlate(on, off), [on, off]);
  useFrame((_, delta) => {
    if (!lever.current) return;
    const wanted = view().cooling ? 0.6 : 2.5;
    lever.current.rotation.x = MathUtils.damp(lever.current.rotation.x, wanted, 16, delta);
  });
  return (
    <OnBoard y={p.y} z={p.z}>
      <Plate
        text={t('sign.cooling').toUpperCase()}
        size={[0.36, 0.075]}
        position={[0, 0.265, 0.004]}
      />
      <Drawing map={map} size={ON_OFF_FACE} position={[0, 0, 0.004]} glow={0.14} />
      <group ref={lever} position={[SLOT_X, 0, 0.02]} rotation={[2.5, 0, 0]}>
        <Model build={buildCoolingLever} />
      </group>
      <Lamp
        position={[0.05, 0, 0.01]}
        color="#5db4ff"
        level={() => (view().cooling ? 1 : 0)}
        scale={0.7}
      />
    </OnBoard>
  );
}

function buildButtonRing(kit: Kit) {
  kit.cylinder('steel', '#8b9099', 0.106, 0.03, [0, 0, 0.012], { axis: 'z', sides: 24 });
}

const PRESS_MS = 220;

function StartButton({
  id,
  color,
}: {
  id: InteractableId & `start.${string}`;
  color: ButtonColor;
}) {
  const p = INTERACT_POINTS[id];
  const cap = useRef<Group>(null);
  const map = useMemo(() => buttonCap(color), [color]);
  const material = useMemo(
    () => new MeshStandardMaterial({ color: COLOR_HEX[color], roughness: 0.4 }),
    [color],
  );
  useEffect(() => () => material.dispose(), [material]);
  useFrame(() => {
    const age = performance.now() - (worldFx.controls[id] ?? -1e9);
    if (cap.current) cap.current.position.z = age < PRESS_MS ? 0.02 : 0.045;
  });
  return (
    <OnBoard y={p.y} z={p.z}>
      <Model build={buildButtonRing} />
      <group ref={cap}>
        <mesh rotation={[Math.PI / 2, 0, 0]} material={material} castShadow>
          <cylinderGeometry args={[0.08, 0.084, 0.05, 28]} />
        </mesh>
        <Drawing map={map} size={[0.15, 0.15]} round position={[0, 0, 0.0265]} glow={0.3} />
      </group>
    </OnBoard>
  );
}

function ManualControls() {
  const t = useT();
  const middle = INTERACT_POINTS['start.white'];
  return (
    <>
      <MachineFace />
      <FuelValve />
      <CoolingLever />
      <OnBoard y={middle.y} z={middle.z}>
        <Plate
          text={t('sign.start').toUpperCase()}
          size={[0.5, 0.075]}
          position={[0, 0.265, 0.004]}
        />
        {[-0.34, 0, 0.34].map((x, i) => (
          <Lamp
            key={x}
            position={[x, -0.2, 0.012]}
            color={statusColor}
            level={(time) => {
              const g = view().generator;
              if (g === 'tripped') return blink(time, 5);
              if (g === 'starting') return blink(time + i * 0.1, 4);
              return g === 'running' ? 1 : g === 'ready' ? 0.5 + 0.3 * Math.sin(time * 3) : 0.04;
            }}
          />
        ))}
      </OnBoard>
      {START_BUTTONS.map(([id, color]) => (
        <StartButton key={id} id={id} color={color} />
      ))}
    </>
  );
}

/** Task 1. Every round has one of the two sets of controls. */
export function StartPanel() {
  const manual = useGameStore((s) => s.view.setup?.start === 'manual');
  return manual ? <ManualControls /> : <Switches />;
}
