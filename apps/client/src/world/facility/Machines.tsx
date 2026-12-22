import {
  DOCUMENT_SPOTS,
  INTERACT_POINTS,
  LOWER_FLOOR,
  SWITCH_COLORS,
  type SwitchColor,
} from '@deadair/shared';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  CanvasTexture,
  type Group,
  MathUtils,
  type Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SRGBColorSpace,
} from 'three';
import { translate, useLanguage } from '../../i18n';
import { fallHeight, fallSeconds } from '../falling';
import { activeIncident, useGameStore, worldFx } from '../game-store';
import { SWITCH_SHAPES } from '../switch-shapes';
import { SWITCH_HEX } from './decals';
import { buildFuse } from './fuse-model';
import type { Kit } from './kit';
import { blink } from './blink';
import { Lamp } from './Lamp';
import { Model } from './Model';
import { DISPLAY_FONT } from './paint';
import { drawScreen, SCREEN_KINDS } from './screens';

const view = () => useGameStore.getState().view;

// ---------------------------------------------------------------------------
// Generator
// ---------------------------------------------------------------------------

function buildFan(kit: Kit) {
  kit.cylinder('steel', '#4a4f58', 0.18, 0.2, [0, 0, 0], { axis: 'x', sides: 14 });
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    kit.box('steel', '#767c86', [0.04, 0.72, 0.26], [0, Math.cos(a) * 0.52, Math.sin(a) * 0.52], {
      rotation: [a, 0.55, 0],
    });
  }
}
function buildShaft(kit: Kit) {
  kit.cylinder('steel', '#8b9099', 0.5, 0.16, [0, 0, 0], { axis: 'x', sides: 18 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    kit.box(
      'paint',
      i % 2 ? '#1c1f24' : '#e0a01e',
      [0.18, 0.13, 0.13],
      [0.02, Math.cos(a) * 0.4, Math.sin(a) * 0.4],
    );
  }
}
function buildSocket(kit: Kit) {
  for (const s of [-1, 1]) {
    kit.box('steel', '#b8863a', [0.07, 0.12, 0.1], [s * 0.2, 0, 0]);
    kit.box('dark', '#d9d4c4', [0.1, 0.2, 0.05], [s * 0.2, 0, -0.06]);
  }
  kit.box('dark', '#3a3f48', [0.62, 0.32, 0.03], [0, 0, -0.09]);
  for (let i = 0; i < 4; i++)
    kit.cylinder(
      'dark',
      ['#8a231b', '#20242a', '#b98a1f', '#2b4a80'][i]!,
      0.014,
      0.36,
      [-0.2 + i * 0.13, -0.32, -0.07],
      { sides: 6 },
    );
}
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
  c.beginPath();
  const shape = SWITCH_SHAPES[color];
  if (shape === 'circle') c.arc(64, 64, 40, 0, Math.PI * 2);
  else for (const [x, y] of shape) c.lineTo(18 + x * 0.92, 18 + y * 0.92);
  c.closePath();
  c.fillStyle = SWITCH_HEX[color];
  c.fill();
  c.lineJoin = 'round';
  c.lineWidth = 9;
  c.strokeStyle = '#ffffff';
  c.stroke();
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Under the lever, lit from inside like the lamps next to it. */
function SwitchTag({ color }: { color: SwitchColor }) {
  const map = useMemo(() => shapeTexture(color), [color]);
  useEffect(() => () => map.dispose(), [map]);
  return (
    <mesh position={[0, -0.46, 0.036]}>
      <planeGeometry args={[0.25, 0.25]} />
      <meshStandardMaterial
        map={map}
        roughness={0.6}
        emissive="#ffffff"
        emissiveMap={map}
        emissiveIntensity={0.55}
      />
    </mesh>
  );
}

function GeneratorSwitch({ color }: { color: SwitchColor }) {
  const lever = useRef<Group>(null);
  const p = INTERACT_POINTS[`generator.${color}`];
  const handle = useMemo(
    () =>
      new MeshStandardMaterial({
        color: SWITCH_HEX[color],
        roughness: 0.35,
        emissive: SWITCH_HEX[color],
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
    <group position={[p.x + 0.33, p.y, p.z]} rotation={[0, -Math.PI / 2, 0]}>
      <Model build={buildLeverBase} />
      <SwitchTag color={color} />
      <group ref={lever} position={[0, -0.02, 0.04]}>
        <Model build={buildLever} />
        <mesh position={[0, 0.3, 0.05]} material={handle} castShadow>
          <boxGeometry args={[0.2, 0.11, 0.1]} />
        </mesh>
      </group>
      <Lamp
        position={[0, 0.24, 0.035]}
        color={SWITCH_HEX[color]}
        scale={1.3}
        level={(time) => {
          const g = view().generator;
          if (performance.now() - worldFx.switches[color] < SWITCH_THROW_MS) return 1.4;
          return g === 'ready' ? 0.35 + 0.25 * Math.sin(time * 3) : g === 'running' ? 0.8 : 0;
        }}
      />
    </group>
  );
}

function Generator() {
  const fan = useRef<Group>(null);
  const shaft = useRef<Group>(null);
  const speed = useRef(0);
  const installed = useGameStore((s) => s.view.fuse === 'installed');
  useFrame((_, delta) => {
    const g = view().generator;
    const wanted = g === 'running' ? 22 : g === 'starting' ? 12 : 0;
    speed.current +=
      (wanted - speed.current) * Math.min(1, delta * (wanted > speed.current ? 0.9 : 1.6));
    if (fan.current) fan.current.rotation.x += speed.current * delta;
    if (shaft.current) shaft.current.rotation.x -= speed.current * delta * 1.3;
  });
  const socket = INTERACT_POINTS['generator.fuse'];
  const statusColor = () => {
    const g = view().generator;
    return g === 'running' ? '#46ff8a' : g === 'ready' || g === 'starting' ? '#ffb020' : '#ff2a1c';
  };
  const statusLevel = (time: number) => {
    const g = view().generator;
    return g === 'running' || g === 'ready'
      ? 1
      : g === 'starting'
        ? blink(time, 6)
        : blink(time, g === 'tripped' ? 5 : 0.9);
  };
  return (
    <>
      <group ref={fan} position={[26.4 - 4.55, 1.5, -4.1]}>
        <Model build={buildFan} />
      </group>
      <group ref={shaft} position={[26.4 - 0.72, 1.78, -4.1]}>
        <Model build={buildShaft} />
      </group>
      {[0, 1, 2].map((i) => (
        <Lamp
          key={i}
          position={[26.4 - 1.2 + i * 0.25, 1.56, -4.1 + 1.54]}
          color={statusColor}
          level={statusLevel}
        />
      ))}
      <group position={[socket.x + 0.36, socket.y, socket.z]} rotation={[0, -Math.PI / 2, 0]}>
        <Model build={buildSocket} />
        {installed && <Model build={buildFuse} />}
        <Lamp
          position={[0, 0.27, -0.02]}
          color={() => (view().fuse === 'installed' ? '#46ff8a' : '#ff2a1c')}
          level={(t) => (view().fuse === 'installed' ? 0.9 : blink(t, 1.2))}
          scale={1.5}
        />
      </group>
      {SWITCH_COLORS.map((color) => (
        <GeneratorSwitch key={color} color={color} />
      ))}
      {/* How many switches of the sequence are in: never whether they are right. */}
      {[0, 1, 2, 3].map((i) => (
        <group key={i} position={[34.07, 1.83, 0.9 + i * 0.3]} rotation={[0, -Math.PI / 2, 0]}>
          <Lamp
            position={[0, 0, 0]}
            scale={1.5}
            color={() =>
              view().generator === 'tripped'
                ? '#ff2a1c'
                : view().generator === 'running'
                  ? '#46ff8a'
                  : '#ffb020'
            }
            level={(time) => {
              const v = view();
              if (v.generator === 'tripped') return blink(time, 5);
              if (v.generator === 'running') return 1;
              if (v.generator === 'starting') return blink(time + i * 0.1, 4);
              return i < v.generatorProgress ? 1.2 : 0.04;
            }}
          />
        </group>
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------
// Pump
// ---------------------------------------------------------------------------

function buildWheel(kit: Kit) {
  kit.ring('paint', '#b3261c', 0.34, 0.035, [0, 0, 0]);
  for (let i = 0; i < 3; i++)
    kit.box('paint', '#b3261c', [0.66, 0.045, 0.035], [0, 0, 0], {
      rotation: [0, 0, (i * Math.PI) / 3],
    });
  kit.cylinder('steel', '#8b9099', 0.07, 0.09, [0, 0, 0], { axis: 'z', sides: 12 });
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
function buildPumpButton(kit: Kit) {
  kit.box('hazard', '#ffffff', [0.36, 0.36, 0.04], [0, 0, 0], { bevel: 0.01 });
  kit.cylinder('paint', '#1f7a43', 0.12, 0.08, [0, 0, 0.05], { axis: 'z', sides: 18 });
}

function Pump() {
  const wheel = useRef<Group>(null);
  const rotors = useRef<Group>(null);
  const speed = useRef(0);
  const turn = useRef(0);
  useFrame((_, delta) => {
    const v = view();
    // The wheel spins back by itself when nobody follows up at the panel.
    const wanted = v.pump === 'running' ? 9 : v.valveEngaged ? 5 : 0;
    turn.current += (wanted - turn.current) * Math.min(1, delta * (v.valveEngaged ? 5 : 1.4));
    if (wheel.current) wheel.current.rotation.z = turn.current;
    speed.current += ((v.pump === 'running' ? 16 : 0) - speed.current) * Math.min(1, delta * 0.8);
    for (const r of rotors.current?.children ?? []) r.rotation.z -= speed.current * delta;
  });
  const valve = INTERACT_POINTS['pump.valve'];
  const panel = INTERACT_POINTS['pump.panel'];
  const state = () =>
    view().pump === 'running' ? '#46ff8a' : view().pump === 'standby' ? '#ffb020' : '#ff2a1c';
  const level = (t: number) => (view().pump === 'noPower' ? blink(t, 0.7) * 0.6 : 1);
  return (
    <>
      <group ref={wheel} position={[valve.x, valve.y, valve.z - 0.28]}>
        <Model build={buildWheel} />
      </group>
      <Lamp
        position={[valve.x, valve.y + 0.33, valve.z - 0.06]}
        color={() => (view().valveEngaged ? '#46ff8a' : state())}
        level={level}
        scale={1.6}
      />
      <group ref={rotors}>
        {[-1.7, 1.7].map((x) => (
          <group key={x} position={[x, LOWER_FLOOR + 1.4, 33.4 - 0.47]} rotation={[0, 0, x]}>
            <Model build={buildRotor} />
          </group>
        ))}
      </group>
      <group position={[panel.x + 0.12, panel.y, panel.z]} rotation={[0, -Math.PI / 2, 0]}>
        <group position={[0, -0.12, 0]}>
          <Model build={buildPumpButton} />
          <Lamp
            position={[0, 0, 0.1]}
            scale={2.6}
            color={() => (view().panelEngaged ? '#46ff8a' : state())}
            level={(t) => (view().panelEngaged ? 1.3 : level(t) * 0.5)}
          />
        </group>
        {[-0.36, -0.18, 0, 0.18, 0.36].map((x, i) => (
          <Lamp
            key={x}
            position={[x, 0.28, 0]}
            color={() => (i < 4 - view().water * 4 ? '#46ff8a' : '#ff2a1c')}
            level={(t) => (view().pump === 'noPower' ? blink(t + i, 0.5) * 0.5 : 0.9)}
          />
        ))}
      </group>
    </>
  );
}

// ---------------------------------------------------------------------------
// Screens
// ---------------------------------------------------------------------------

/** position, turn around Y, tilt around X, width, height, picture */
const SCREENS: [number, number, number, number, number, number, number, number][] = [
  ...[2, 0, 2, 1, 3].map(
    (kind, i) =>
      [-30.52, 2.18, 3.1 - i * 2.05, Math.PI / 2, 0, 1.72, 1.28, kind] as [
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
      ],
  ),
  ...[-4.2, 1.7].flatMap((z) =>
    [-0.6, 0.6].map(
      (o, k) =>
        [-25.81, 1.2, z - o, Math.PI / 2, 0, 0.7, 0.42, k ? 3 : 1] as [
          number,
          number,
          number,
          number,
          number,
          number,
          number,
          number,
        ],
    ),
  ),
];

function Screens() {
  const power = useGameStore((s) => s.view.generator === 'running');
  const pumps = useGameStore((s) => s.view.pump === 'running');
  const exit = useGameStore((s) => s.view.exit === 'open');
  const language = useLanguage();
  const textures = useMemo(
    () => SCREEN_KINDS.map((kind) => drawScreen(kind, { power, pumps, exit }, language)),
    [power, pumps, exit, language],
  );
  const materials = useMemo(
    () => textures.map((map) => new MeshBasicMaterial({ map, toneMapped: false })),
    [textures],
  );
  useEffect(
    () => () => {
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
    [materials, textures],
  );
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const dark = activeIncident('blackout');
    for (const [i, m] of materials.entries()) {
      const flick = Math.sin(t * 31 + i * 9) * Math.sin(t * 7.3 + i) > 0.86 ? 0.45 : 1;
      m.color.setScalar(dark ? 0.04 : 1.25 * flick * (i === 2 ? 0.75 + 0.35 * Math.sin(t * 5) : 1));
    }
  });
  // Angled panels on the operator desks around the reactor.
  const desks = [1, 4, 7, 10].map((i) => ((i + 0.5) / 12) * Math.PI * 2);
  return (
    <>
      {SCREENS.map(([x, y, z, turn, tilt, w, h, kind], i) => (
        <mesh key={i} position={[x, y, z]} rotation={[tilt, turn, 0]} material={materials[kind]}>
          <planeGeometry args={[w, h]} />
        </mesh>
      ))}
      {desks.map((a, i) => (
        <group key={a} rotation={[0, a, 0]}>
          <mesh
            position={[0, 1.468, 2.7]}
            rotation={[-Math.PI / 2 + 0.42, 0, 0]}
            material={materials[i % 2 ? 1 : 3]}
          >
            <planeGeometry args={[0.95, 0.44]} />
          </mesh>
        </group>
      ))}
    </>
  );
}

/** Glowing slits of the reactor core: blue below, red above; green-white once stable. */
function ReactorGlow() {
  const blue = useMemo(() => new MeshBasicMaterial({ toneMapped: false }), []);
  const red = useMemo(() => new MeshBasicMaterial({ toneMapped: false }), []);
  useEffect(() => () => [blue, red].forEach((m) => m.dispose()), [blue, red]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const powered = view().generator === 'running';
    const dark = activeIncident('blackout') ? 0.15 : 1;
    blue.color
      .set(powered ? '#7fd0ff' : '#3f86ff')
      .multiplyScalar((powered ? 2.6 : 1.7 + 0.3 * Math.sin(t * 1.7)) * dark);
    red.color
      .set(powered ? '#8dffb8' : '#ff3a22')
      .multiplyScalar((powered ? 1.5 : 1.5 + 0.9 * Math.sin(t * 3.1)) * dark);
  });
  return (
    <>
      {Array.from({ length: 12 }, (_, i) => {
        const a = ((i + 0.5) / 12) * Math.PI * 2;
        return (
          <group key={i} rotation={[0, a, 0]}>
            <mesh position={[0, 3.2, 1.93]} material={blue}>
              <boxGeometry args={[0.66, 0.26, 0.04]} />
            </mesh>
            <mesh position={[0, 4.48, 2.15]} material={red}>
              <boxGeometry args={[0.62, 0.34, 0.04]} />
            </mesh>
            {i % 3 === 1 && (
              <mesh position={[0, 2.26, 2.24]} material={blue}>
                <boxGeometry args={[0.5, 0.05, 0.03]} />
              </mesh>
            )}
          </group>
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------------------
// Fuse, document, override
// ---------------------------------------------------------------------------

function LooseFuse() {
  const visible = useGameStore((s) => s.view.fuse === 'world');
  const p = useGameStore((s) => s.view.fusePosition);
  const halo = useRef<Mesh>(null);
  const body = useRef<Group>(null);
  useFrame(({ clock }) => {
    if (halo.current) halo.current.scale.setScalar(1 + 0.16 * Math.sin(clock.elapsedTime * 3));
    // Dropped over a railing: it falls, tumbling, and bounces.
    const { metres, startedAt } = worldFx.fuseFall;
    const age = (performance.now() - startedAt) / 1000;
    const left = Math.max(0, 1 - age / fallSeconds(Math.max(0.01, metres)));
    body.current?.position.setY(fallHeight(metres, age));
    body.current?.rotation.set(left * metres * 2.4, 0.6, left * metres);
  });
  if (!visible) return null;
  return (
    <group position={[p.x, p.y, p.z]}>
      <group ref={body} rotation={[0, 0.6, 0]} scale={1.25}>
        <Model build={buildFuse} />
      </group>
      <mesh ref={halo} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]}>
        <ringGeometry args={[0.24, 0.27, 32]} />
        <meshBasicMaterial color={[1.8, 1.1, 0.3]} toneMapped={false} transparent opacity={0.8} />
      </mesh>
      <pointLight color="#ffb347" intensity={1.6} distance={2.6} />
    </group>
  );
}

function paperTexture(title: string, subtitle: string): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 256;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#e9e2cd';
  c.fillRect(0, 0, 192, 256);
  c.fillStyle = '#8c1c14';
  c.fillRect(0, 0, 192, 36);
  c.fillStyle = '#f3ecd8';
  c.font = `800 26px ${DISPLAY_FONT}`;
  c.fillText(title, 14, 27, 164);
  c.fillStyle = '#2a2a2a';
  c.font = `700 21px ${DISPLAY_FONT}`;
  c.fillText(subtitle, 14, 66, 164);
  c.fillStyle = 'rgba(40,40,40,0.55)';
  for (let i = 0; i < 9; i++) c.fillRect(14, 84 + i * 17, 90 + ((i * 47) % 74), 5);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function DocumentSheet() {
  const spot = useGameStore((s) => DOCUMENT_SPOTS[s.view.documentSpot] ?? DOCUMENT_SPOTS[0]!);
  const language = useLanguage();
  const texture = useMemo(
    () =>
      paperTexture(
        translate(language, 'game.doc.title').toUpperCase(),
        translate(language, 'screen.sequence').toUpperCase(),
      ),
    [language],
  );
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <group position={[spot.x, spot.y, spot.z]} rotation={[0, spot.rotationY, 0]}>
      <mesh rotation={[0, 0, -0.03]} position={[0, 0, 0.012]}>
        <planeGeometry args={[0.42, 0.56]} />
        <meshStandardMaterial
          map={texture}
          roughness={0.85}
          emissiveMap={texture}
          emissive="#ffffff"
          emissiveIntensity={0.1}
        />
      </mesh>
      {[-0.52, 0.5].map((x, i) => (
        <mesh key={x} position={[x, i ? -0.08 : 0.1, 0.006]} rotation={[0, 0, i ? 0.06 : -0.08]}>
          <planeGeometry args={[0.28, 0.36]} />
          <meshStandardMaterial color="#b9b29c" roughness={0.9} />
        </mesh>
      ))}
    </group>
  );
}

function buildOverride(kit: Kit) {
  kit.cylinder('paint', '#c0251b', 0.13, 0.1, [0, 0, 0], { sides: 20, topRadius: 0.115 });
  kit.cylinder('steel', '#8b9099', 0.16, 0.035, [0, -0.05, 0], { sides: 20 });
}

function ExitOverride() {
  const p = INTERACT_POINTS['exit.override'];
  const color = () =>
    view().exit === 'open' ? '#46ff8a' : view().exit === 'ready' ? '#ffb020' : '#ff2a1c';
  return (
    <group position={[p.x - 0.07, p.y + 0.07, p.z]}>
      <Model build={buildOverride} />
      {[-0.27, 0.27].map((z) => (
        <group key={z} position={[0, -0.02, z]} rotation={[-Math.PI / 2, 0, 0]}>
          <Lamp
            position={[0, 0, 0]}
            scale={1.7}
            color={color}
            level={(t) =>
              view().exit === 'ready' ? blink(t, 2) * 1.3 : view().exit === 'open' ? 1 : 0.4
            }
          />
        </group>
      ))}
    </group>
  );
}

export function Machines() {
  return (
    <>
      <Generator />
      <Pump />
      <Screens />
      <ReactorGlow />
      <LooseFuse />
      <DocumentSheet />
      <ExitOverride />
    </>
  );
}
