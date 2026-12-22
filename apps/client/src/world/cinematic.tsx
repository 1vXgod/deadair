import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { MathUtils, Vector3, type PerspectiveCamera } from 'three';
import { SHOTS, type Shot } from './shots';

const SHOT_SECONDS = 13;
const position = new Vector3();

/** Slow camera moves through the facility, behind the menus and the lobby. */
export function CinematicCamera({
  still,
  shots = SHOTS,
}: {
  still: boolean;
  shots?: readonly Shot[];
}) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const started = useRef<number | null>(null);
  useEffect(() => {
    started.current = null;
  }, [shots]);
  useFrame(({ clock }) => {
    started.current ??= clock.elapsedTime;
    const time = still ? 0 : clock.elapsedTime - started.current;
    const [from, to, look] = shots[Math.floor(time / SHOT_SECONDS) % shots.length]!;
    const t = MathUtils.smoothstep((time % SHOT_SECONDS) / SHOT_SECONDS, -0.2, 1.2);
    camera.position.fromArray(from).lerp(position.fromArray(to), t);
    camera.lookAt(look[0]!, look[1]!, look[2]!);
  });
  return null;
}

/** Lowers the resolution when the device can't keep up, and raises it again when it can. */
export function AdaptiveResolution({ range }: { range: [min: number, max: number] }) {
  const setDpr = useThree((s) => s.setDpr);
  const state = useRef({ time: 0, frames: 0, scale: 1, calm: 0 });
  useEffect(() => {
    state.current = { time: 0, frames: 0, scale: 1, calm: 0 };
  }, [range]);
  useFrame((_, delta) => {
    const s = state.current;
    // Hidden tabs and loading hitches say nothing about the device.
    if (delta > 0.25) return;
    s.time += delta;
    s.frames += 1;
    if (s.time < 2) return;
    const fps = s.frames / s.time;
    s.time = 0;
    s.frames = 0;
    let scale = s.scale;
    if (fps < 45) {
      scale = Math.max(0.55, scale - 0.15);
      s.calm = 0;
    } else if (fps > 57 && ++s.calm >= 5) {
      scale = Math.min(1, scale + 0.1);
      s.calm = 0;
    }
    if (scale === s.scale) return;
    s.scale = scale;
    const native = Math.min(range[1], Math.max(range[0], window.devicePixelRatio));
    setDpr(native * scale);
  });
  return null;
}
