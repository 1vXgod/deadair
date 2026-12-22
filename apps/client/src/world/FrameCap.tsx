import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';

/**
 * Draws at roughly `fps` whatever the screen's refresh rate, for scenes behind menus: a
 * 200 Hz screen would otherwise keep the graphics card fully busy for a title screen.
 * Needs a canvas with `frameloop="demand"`.
 */
export function FrameCap({ fps }: { fps: number }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    // A little early, so that fast screens land on an even divisor (200 Hz: every 3rd frame).
    const interval = 810 / fps;
    let last = 0;
    let id = requestAnimationFrame(function tick(now) {
      id = requestAnimationFrame(tick);
      if (now - last < interval) return;
      last = now;
      invalidate();
    });
    return () => cancelAnimationFrame(id);
  }, [fps, invalidate]);
  return null;
}
