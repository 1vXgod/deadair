import { Component, lazy, Suspense, useState, type ReactNode } from 'react';
import { useEffectiveSettings } from '../stores/settings';
import { webglSupport } from '../world/input';

const SceneBackdrop = lazy(() => import('../world/SceneBackdrop'));

/** The menus must work without the live scene: if it fails, the picture stays. */
class PictureOnError extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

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
        <PictureOnError>
          <Suspense fallback={null}>
            <SceneBackdrop />
          </Suspense>
        </PictureOnError>
      )}
      <div className="backdrop__shade" />
    </div>
  );
}
