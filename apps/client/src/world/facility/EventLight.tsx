import { useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import { PointLight } from 'three';
import { useGameStore, worldFx } from '../game-store';

const FLASH_SECONDS = 0.35;

/**
 * One small light for whatever needs it: the flash of a short circuit, otherwise the glow of the
 * loose fuse. It is always in the scene, so nothing has to be compiled when something happens.
 */
export function EventLight() {
  const light = useMemo(() => new PointLight('#ffffff', 0, 9), []);
  useFrame(() => {
    const { at, startedAt } = worldFx.flash;
    const age = (performance.now() - startedAt) / 1000;
    const { fuse, fusePosition } = useGameStore.getState().view;
    if (age < FLASH_SECONDS) {
      light.position.set(at.x, at.y, at.z);
      light.color.set('#bcd4ff');
      light.distance = 9;
      light.intensity = 45 * (1 - age / FLASH_SECONDS) ** 2;
    } else if (fuse === 'world') {
      light.position.set(fusePosition.x, fusePosition.y, fusePosition.z);
      light.color.set('#ffb347');
      light.distance = 2.6;
      light.intensity = 1.6;
    } else {
      light.intensity = 0;
    }
  });
  return <primitive object={light} />;
}
