import { STAMINA } from '@deadair/shared';
import { useEffect, useRef } from 'react';
import { useT } from '../../i18n';
import { myStamina } from '../stamina';

/** A thin bar in the middle, only while stamina is being used or coming back. */
export function StaminaBar() {
  const t = useT();
  const bar = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLSpanElement>(null);
  // It changes every frame, so it is drawn without React.
  useEffect(() => {
    let frame = 0;
    const draw = () => {
      const { level, exhausted } = myStamina;
      if (bar.current && fill.current) {
        bar.current.dataset.shown = String(level < 1);
        bar.current.dataset.exhausted = String(exhausted);
        bar.current.ariaValueNow = String(Math.round(level * 100));
        fill.current.style.transform = `scaleX(${level})`;
      }
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div
      ref={bar}
      className="gh-stamina"
      data-testid="stamina"
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={100}
      aria-label={t('game.stamina')}
    >
      <span ref={fill} />
      <i style={{ left: `${STAMINA.recoverAt * 100}%` }} />
    </div>
  );
}
