import { roomAt, ROOMS, type GameView, type RoomId } from '@deadair/shared';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import {
  AdditiveBlending,
  BoxGeometry,
  Color,
  ConeGeometry,
  DoubleSide,
  DynamicDrawUsage,
  FogExp2,
  Group,
  HemisphereLight,
  InstancedMesh,
  MathUtils,
  Matrix4,
  MeshBasicMaterial,
  type Object3D,
  PointLight,
  Quaternion,
  ShaderMaterial,
  SpotLight,
  Vector3,
} from 'three';
import { activeIncident, useGameStore } from '../game-store';
import type { QualityPreset } from '../quality';
import { FIXTURES, type Fixture } from './fixtures';

/**
 * Sixty light fixtures, a dozen real lights. Every fixture always glows (instanced
 * lenses and beams), and a fixed pool of point lights moves to the fixtures that matter
 * most from where the camera stands, fading out before it moves so nothing pops. The
 * number of lights never changes, so shaders never recompile during play.
 */

interface Mood {
  sky: string;
  ground: string;
  ambient: number;
  fog: string;
  density: number;
}

/** Bounce light and haze per room, before and after power is restored. */
const MOODS: Record<RoomId, Mood> = {
  hall: { sky: '#8c5a66', ground: '#4a2026', ambient: 2.18, fog: '#2a0d12', density: 0.021 },
  east: { sky: '#8a6250', ground: '#40241c', ambient: 1.71, fog: '#241410', density: 0.026 },
  generator: { sky: '#a58662', ground: '#4d3720', ambient: 2.18, fog: '#221810', density: 0.02 },
  west: { sky: '#7a5a68', ground: '#3a2028', ambient: 1.71, fog: '#1d1118', density: 0.026 },
  control: { sky: '#6277ad', ground: '#1f2a46', ambient: 2.18, fog: '#0d1426', density: 0.022 },
  south: { sky: '#55709c', ground: '#1d2c44', ambient: 1.8, fog: '#0c1524', density: 0.03 },
  pump: { sky: '#5a80b8', ground: '#1b3350', ambient: 2.09, fog: '#0a1a2e', density: 0.03 },
  exit: { sky: '#86b89a', ground: '#28402f', ambient: 2.09, fog: '#0f1f17', density: 0.02 },
};
const POWERED_SKY = new Color('#aeb8c8');

const NEIGHBOURS: Record<RoomId, readonly RoomId[]> = {
  hall: ['hall', 'east', 'west', 'south', 'exit'],
  east: ['east', 'hall', 'generator'],
  generator: ['generator', 'east'],
  west: ['west', 'hall', 'control'],
  control: ['control', 'west'],
  south: ['south', 'hall', 'pump'],
  pump: ['pump', 'south'],
  exit: ['exit', 'hall'],
};

const isOn = (f: Fixture, powered: boolean) =>
  f.circuit === 'always' || (f.circuit === 'powered') === powered;

/** Brightness of a fixture right now, 0…1, including flicker, beacons and blackouts. */
function level(f: Fixture, index: number, time: number, view: GameView, blackout: boolean): number {
  const powered = view.generator === 'running';
  if (!isOn(f, powered)) return 0;
  if (blackout && !f.beacon) return f.circuit === 'always' && index % 5 === 0 ? 0.25 : 0;
  let v = 1;
  if (f.beacon) v = 0.35 + 0.65 * Math.max(0, Math.sin(time * 4.2 + index * Math.PI)) ** 2;
  else if (f.circuit === 'emergency') v = 0.86 + 0.14 * Math.sin(time * 2.1 + index);
  if (f.flicker && !powered) {
    const n = Math.sin(time * 13.7 + index * 7.1) * Math.sin(time * 5.3 + index * 3.3);
    if (n > 1 - f.flicker * 0.7) v *= 0.12 + 0.3 * Math.abs(Math.sin(time * 61));
  }
  if (view.generator === 'starting') v *= 0.45 + 0.55 * Math.abs(Math.sin(time * 9 + index));
  return v;
}

const beamShader = {
  vertexShader: /* glsl */ `
    varying float vAlong; varying vec3 vTint; varying vec3 vN; varying vec3 vV;
    void main() {
      vAlong = uv.y; vTint = instanceColor;
      vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
      vV = normalize(-mv.xyz);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    varying float vAlong; varying vec3 vTint; varying vec3 vN; varying vec3 vV;
    void main() {
      float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);
      gl_FragColor = vec4(vTint * edge * vAlong * vAlong, 1.0);
    }`,
};

const position = new Vector3();
const scale = new Vector3();
const quaternion = new Quaternion();
const matrix = new Matrix4();
const color = new Color();
const mixed = new Color();
const UP = new Vector3(0, 1, 0);

class Rig {
  readonly group = new Group();
  private readonly pool: { light: PointLight; fixture: number; target: number }[] = [];
  private readonly keys: { light: SpotLight; fixture: number; target: number }[] = [];
  private readonly lenses: InstancedMesh;
  private readonly beams: InstancedMesh;
  private readonly lensIndex: number[] = [];
  private readonly beamIndex: number[] = [];
  private readonly hemisphere = new HemisphereLight('#ffffff', '#000000', 1);
  private readonly colors = FIXTURES.map((f) => new Color(f.color));
  private readonly levels = new Float32Array(FIXTURES.length);
  private assignTimer = 0;
  private ready = false;
  readonly fog = new FogExp2('#1a0a0d', 0.03);

  constructor(preset: QualityPreset) {
    this.group.add(this.hemisphere);
    for (let i = 0; i < preset.lights; i++) {
      const light = new PointLight('#ffffff', 0, 12, 2);
      this.pool.push({ light, fixture: -1, target: -1 });
      this.group.add(light);
    }
    for (let i = 0; i < preset.keyLights; i++) {
      const light = new SpotLight('#ffffff', 0, 20, 1.15, 0.75, 2);
      light.castShadow = preset.shadows;
      light.shadow.mapSize.setScalar(preset.shadowMapSize);
      light.shadow.camera.near = 0.4;
      light.shadow.bias = -0.0006;
      light.shadow.normalBias = 0.025;
      light.shadow.radius = 3;
      this.keys.push({ light, fixture: -1, target: -1 });
      this.group.add(light, light.target);
    }

    for (const [i, f] of FIXTURES.entries()) {
      if (f.lens) this.lensIndex.push(i);
      if (f.lens && f.aim) this.beamIndex.push(i);
    }
    this.lenses = new InstancedMesh(
      new BoxGeometry(1, 1, 1),
      new MeshBasicMaterial({ toneMapped: false }),
      this.lensIndex.length,
    );
    const cone = new ConeGeometry(1, 1, 24, 1, true).translate(0, -0.5, 0);
    this.beams = new InstancedMesh(
      cone,
      new ShaderMaterial({
        ...beamShader,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
      }),
      this.beamIndex.length,
    );
    for (const [k, i] of this.lensIndex.entries()) {
      const f = FIXTURES[i]!;
      quaternion.setFromAxisAngle(UP, f.turn ?? 0);
      matrix.compose(position.set(...f.position), quaternion, scale.set(...f.lens!));
      this.lenses.setMatrixAt(k, matrix);
      this.lenses.setColorAt(k, color.set('#000'));
    }
    for (const [k, i] of this.beamIndex.entries()) {
      const f = FIXTURES[i]!;
      const height = f.key ? 5.2 : 2.6;
      const spread = height * 0.62;
      quaternion.identity();
      matrix.compose(
        position.set(...f.position),
        quaternion,
        scale.set(spread + (f.lens![0] > 1 ? 0.6 : 0), height, spread),
      );
      this.beams.setMatrixAt(k, matrix);
      this.beams.setColorAt(k, color.set('#000'));
    }
    for (const mesh of [this.lenses, this.beams]) {
      mesh.instanceColor!.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
    this.beams.renderOrder = 5;
  }

  update(delta: number, time: number, camera: Object3D) {
    const view = useGameStore.getState().view;
    const powered = view.generator === 'running';
    const blackout = activeIncident('blackout');
    const eye = camera.position;
    const room = roomAt(eye.x, eye.z, 0.3) ?? 'hall';
    for (const [i, f] of FIXTURES.entries()) this.levels[i] = level(f, i, time, view, blackout);

    for (const [k, i] of this.lensIndex.entries()) {
      const l = this.levels[i]!;
      this.lenses.setColorAt(k, mixed.copy(this.colors[i]!).multiplyScalar(0.05 + l * 2.6));
    }
    for (const [k, i] of this.beamIndex.entries()) {
      const strength = FIXTURES[i]!.key ? 0.085 : 0.06;
      this.beams.setColorAt(
        k,
        mixed.copy(this.colors[i]!).multiplyScalar(this.levels[i]! * strength),
      );
    }
    this.lenses.instanceColor!.needsUpdate = true;
    this.beams.instanceColor!.needsUpdate = true;

    this.assignTimer -= delta;
    if (this.assignTimer <= 0) {
      this.assignTimer = 0.2;
      this.assign(eye, room, powered);
    }
    const fade = this.ready ? delta * 6 : 1;
    for (const slot of this.pool) this.drive(slot, fade, 1);
    for (const slot of this.keys) this.drive(slot, fade, 1);
    this.ready = true;

    // Bounce light and haze follow the room the camera is in.
    const mood = MOODS[room];
    const k = 1 - Math.exp(-delta * 2.5);
    color.set(mood.sky);
    if (powered) color.lerp(POWERED_SKY, 0.65);
    this.hemisphere.color.lerp(color, k);
    this.hemisphere.groundColor.lerp(color.set(mood.ground), k);
    const ambient = mood.ambient * (blackout ? 0.32 : powered ? 1.6 : 1);
    this.hemisphere.intensity = MathUtils.lerp(this.hemisphere.intensity, ambient, k);
    this.fog.color.lerp(color.set(mood.fog), k);
    this.fog.density = MathUtils.lerp(this.fog.density, mood.density, k);
  }

  private drive(
    slot: { light: PointLight | SpotLight; fixture: number; target: number },
    fade: number,
    gain: number,
  ) {
    const { light } = slot;
    if (slot.fixture !== slot.target) {
      // Fade out where it is, then move.
      light.intensity = MathUtils.lerp(light.intensity, 0, Math.min(1, fade * 2));
      if (light.intensity > 0.5 && slot.fixture >= 0) return;
      slot.fixture = slot.target;
      light.intensity = 0;
      if (slot.fixture < 0) return;
      const f = FIXTURES[slot.fixture]!;
      const [x, y, z] = f.position;
      light.position.set(x, y - (f.aim ? 0.15 : 0), z);
      light.color.copy(this.colors[slot.fixture]!);
      light.distance = f.range;
      if (light instanceof SpotLight) {
        light.target.position.set(x, y - 5, z + 0.01);
        light.target.updateMatrixWorld();
      } else if (!f.aim && f.lens) {
        // Wall lamps shine from in front of the lens, not from inside the wall.
        const r = ROOMS[f.room];
        position.set(f.turn ? (r.minX + r.maxX) / 2 : x, y, f.turn ? z : (r.minZ + r.maxZ) / 2);
        light.position.addScaledVector(position.sub(light.position).normalize(), 0.3);
      }
    }
    if (slot.fixture < 0) return;
    const wanted = FIXTURES[slot.fixture]!.intensity * this.levels[slot.fixture]! * gain;
    light.intensity = MathUtils.lerp(light.intensity, wanted, Math.min(1, fade * 2.5));
  }

  private assign(eye: Vector3, room: RoomId, powered: boolean) {
    const near = NEIGHBOURS[room];
    const ranked = FIXTURES.map((f, i) => {
      if (!isOn(f, powered) || !near.includes(f.room)) return { i, score: 0 };
      const d = Math.hypot(eye.x - f.position[0], eye.y - f.position[1], eye.z - f.position[2]);
      const here = f.room === room ? 3 : 1;
      return { i, score: (here * Math.sqrt(f.intensity)) / (6 + d) };
    })
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score);
    const keyed = ranked.filter((r) => FIXTURES[r.i]!.key).slice(0, this.keys.length);
    this.fill(
      this.keys,
      keyed.map((r) => r.i),
    );
    const taken = new Set(keyed.map((r) => r.i));
    this.fill(
      this.pool,
      ranked
        .filter((r) => !taken.has(r.i))
        .slice(0, this.pool.length)
        .map((r) => r.i),
    );
  }

  /** Keeps lights that are still wanted where they are; only the others move. */
  private fill(slots: { target: number }[], wanted: number[]) {
    const missing = wanted.filter((i) => !slots.some((s) => s.target === i));
    for (const slot of slots)
      if (!wanted.includes(slot.target)) slot.target = missing.shift() ?? -1;
  }

  dispose() {
    for (const { light } of this.keys) light.shadow.map?.dispose();
    this.lenses.dispose();
    this.beams.dispose();
  }
}

export function LightRig({ preset }: { preset: QualityPreset }) {
  const scene = useThree((s) => s.scene);
  const rig = useMemo(() => new Rig(preset), [preset]);
  useEffect(() => {
    scene.fog = rig.fog;
    return () => {
      scene.fog = null;
      rig.dispose();
    };
  }, [rig, scene]);
  useFrame((state, delta) =>
    rig.update(Math.min(delta, 0.1), state.clock.elapsedTime, state.camera),
  );
  return <primitive object={rig.group} />;
}
