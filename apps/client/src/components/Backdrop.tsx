import { lazy, Suspense, useState } from 'react';
import { useEffectiveSettings } from '../stores/settings';
import { webglSupport } from '../world/input';

const SceneBackdrop = lazy(() => import('../world/SceneBackdrop'));

/**
 * The facility behind the menus: a still picture (rendered from the game itself) that the
 * live scene fades in over. Low quality and machines without a graphics card keep the picture.
 */
export function Backdrop({ live = true }: { live?: boolean }) {
  const { graphicsQuality } = useEffectiveSettings();
  const [supported] = useState(() => webglSupport() === 'hardware');
  return (
    <div className="backdrop" aria-hidden="true">
      {live && supported && graphicsQuality !== 'low' && (
        <Suspense fallback={null}>
          <SceneBackdrop />
        </Suspense>
      )}
      <div className="backdrop__shade" />
    </div>
  );
}
