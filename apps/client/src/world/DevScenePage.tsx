import { GRAPHICS_QUALITIES, type GraphicsQuality } from '@deadair/shared';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Physics } from '@react-three/rapier';
import { Suspense, use, useMemo } from 'react';
import { RENDERER } from './renderer';
import { PostFX } from './effects/PostFX';
import { loadDisplayFont } from './facility/decals';
import { Facility } from './facility/Facility';
import { IDLE_VIEW, useGameStore, worldFx } from './game-store';
import { QUALITY_PRESETS } from './quality';

const fontReady = loadDisplayFont();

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
          <Probe />
          {preset.bloom && <PostFX preset={preset} />}
        </Suspense>
      </Canvas>
    </div>
  );
}
