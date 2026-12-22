import { Canvas } from '@react-three/fiber';
import { Physics } from '@react-three/rapier';
import { Suspense, use, useRef, useState } from 'react';
import { useEffectiveSettings } from '../stores/settings';
import { AdaptiveResolution, CinematicCamera } from './cinematic';
import { PostFX } from './effects/PostFX';
import { loadDisplayFont } from './facility/paint';
import { Facility } from './facility/Facility';
import { FrameCap } from './FrameCap';
import { qualityPreset } from './quality';
import { RENDERER } from './renderer';
import { HELMET_COLORS } from './helmet';
import { Worker, type WorkerPose } from './Worker';

const fontReady = loadDisplayFont();
const DPR: [number, number] = [1, 1];

/** A crew standing around in the hall: scenery for the menu, not players. */
const CREW: [x: number, z: number, turn: number][] = [
  [-3.1, 2.9, 2.6],
  [-4.4, 2.2, 1.9],
  [3.6, 0.4, -1.6],
];

function Crew() {
  const pose = useRef<WorkerPose>({ speed: 0, state: 'idle', steps: 0 });
  return (
    <>
      {CREW.map(([x, z, turn], i) => (
        <group key={i} position={[x, 0, z]} rotation={[0, turn, 0]}>
          <Worker color={HELMET_COLORS[i]!} pose={pose} torch={i === 1} />
        </group>
      ))}
    </>
  );
}

function Scene({ onReady }: { onReady: () => void }) {
  use(fontReady);
  const settings = useEffectiveSettings();
  const preset = qualityPreset(settings.graphicsQuality);
  return (
    <>
      <Physics paused>
        <Facility preset={preset} />
      </Physics>
      <Crew />
      <CinematicCamera still={settings.motionReduced} />
      <AdaptiveResolution range={DPR} />
      {preset.bloom && <PostFX preset={preset} />}
      <group
        ref={(node) => {
          if (node) requestAnimationFrame(() => requestAnimationFrame(onReady));
        }}
      />
    </>
  );
}

/** The live facility behind the menus. Fades in over the still picture once it renders. */
export default function SceneBackdrop() {
  const settings = useEffectiveSettings();
  const preset = qualityPreset(settings.graphicsQuality);
  const [ready, setReady] = useState(false);
  return (
    <div className={`backdrop__live${ready ? ' backdrop__live--on' : ''}`} aria-hidden="true">
      <Canvas
        key={`${preset.shadows}-${preset.bloom}`}
        shadows={preset.shadows ? 'percentage' : false}
        dpr={DPR}
        frameloop="demand"
        gl={{ ...RENDERER, antialias: !preset.bloom }}
        camera={{ fov: 62, near: 0.05, far: 90 }}
      >
        <FrameCap fps={60} />
        <Suspense fallback={null}>
          <Scene onReady={() => setReady(true)} />
        </Suspense>
      </Canvas>
    </div>
  );
}
