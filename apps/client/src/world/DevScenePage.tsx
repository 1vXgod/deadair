import { GRAPHICS_QUALITIES, STEPS, type GraphicsQuality } from '@deadair/shared';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Physics } from '@react-three/rapier';
import { Suspense, use, useEffect, useMemo, useRef } from 'react';
import { Vector3 } from 'three';
import { create } from 'zustand';
import { RENDERER } from './renderer';
import { PostFX } from './effects/PostFX';
import { loadDisplayFont } from './facility/paint';
import { Facility } from './facility/Facility';
import { IDLE_VIEW, useGameStore, worldFx } from './game-store';
import { Torches } from './Hands';
import { helmetColor } from './helmet';
import { livePoses, type TorchPose } from './net/live-poses';
import { useTorchStore } from './net/torch-store';
import { QUALITY_PRESETS } from './quality';
import { Worker, type WorkerPose } from './Worker';

const fontReady = loadDisplayFont();

/** A team mate to look at: feet, facing (0 = +z), metres per second, flashlight. */
interface Mate {
  position: [number, number, number];
  yaw: number;
  speed: number;
  torch: boolean;
  carrying?: boolean;
}
const useMate = create<{ mate: Mate | null }>(() => ({ mate: null }));

function DevMate({ position, yaw, speed, torch, carrying }: Mate) {
  const pose = useRef<WorkerPose>({ speed: 0, state: 'idle', steps: 0 });
  const beam = useRef<TorchPose>({ glow: 0, position: new Vector3(), direction: new Vector3() });
  useEffect(() => {
    pose.current = { speed, state: speed > 5 ? 'run' : speed > 0 ? 'walk' : 'idle', steps: 0 };
    beam.current.glow = torch ? 1 : 0;
    livePoses.torches.set('mate', beam.current);
    return () => void livePoses.torches.delete('mate');
  }, [speed, torch]);
  useFrame((_, delta) => {
    pose.current.steps += (speed * delta) / STEPS.strideMetres[speed > 5 ? 'run' : 'walk'];
  });
  return (
    <group position={position} rotation={[0, yaw, 0]}>
      <Worker
        color={helmetColor('mate')}
        pose={pose}
        carrying={carrying}
        torch={torch}
        beam={beam}
      />
    </group>
  );
}

function Mates() {
  const mate = useMate((s) => s.mate);
  return mate && <DevMate {...mate} />;
}

function Probe() {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const times = useMemo<number[]>(() => [], []);
  gl.info.autoReset = false;
  useFrame(() => {
    times.push(performance.now());
    if (times.length > 121) times.shift();
    const w = window as unknown as Record<string, unknown>;
    w.__scene = {
      frames: ((w.__scene as { frames?: number } | undefined)?.frames ?? 0) + 1,
      ms: (times.at(-1)! - times[0]!) / Math.max(1, times.length - 1),
      calls: gl.info.render.calls,
      triangles: gl.info.render.triangles,
      look: (x: number, y: number, z: number, tx: number, ty: number, tz: number) => {
        camera.position.set(x, y, z);
        camera.lookAt(tx, ty, tz);
      },
      store: useGameStore,
      torch: useTorchStore,
      mate: useMate,
      fx: worldFx,
      idle: IDLE_VIEW,
    };
    gl.info.reset();
  }, -1);
  return null;
}

/** Development only (/dev/scene): the facility with a free camera, for art checks. */
export function DevScenePage() {
  use(fontReady);
  const asked = new URLSearchParams(location.search).get('quality') as GraphicsQuality | null;
  const preset = QUALITY_PRESETS[asked && GRAPHICS_QUALITIES.includes(asked) ? asked : 'high'];
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#000' }}>
      <Canvas
        shadows={preset.shadows ? 'percentage' : false}
        dpr={1}
        gl={{
          antialias: !preset.bloom,
          powerPreference: 'high-performance',
          toneMapping: RENDERER.toneMapping,
          toneMappingExposure: RENDERER.toneMappingExposure,
        }}
        camera={{ fov: 72, near: 0.05, far: 90, position: [-7.5, 1.65, 8] }}
      >
        <Suspense fallback={null}>
          <Physics paused>
            <Facility preset={preset} />
          </Physics>
          <Torches mates={preset.mateTorches} calm={false} />
          <Mates />
          <Probe />
          {preset.bloom && <PostFX preset={preset} />}
        </Suspense>
      </Canvas>
    </div>
  );
}
