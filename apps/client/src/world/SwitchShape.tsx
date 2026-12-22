import type { SwitchColor } from '@deadair/shared';
import { SWITCH_SHAPES } from './switch-shapes';

/** The shape of a colour next to its name. */
export function SwitchShape({ color }: { color: SwitchColor }) {
  const shape = SWITCH_SHAPES[color];
  return (
    <svg
      className={`switch-shape switch-shape--${color}`}
      viewBox="-4 -4 108 108"
      aria-hidden="true"
      data-shape={color}
    >
      {shape === 'circle' ? (
        <circle cx={50} cy={50} r={44} />
      ) : (
        <polygon points={shape.map((corner) => corner.join()).join(' ')} />
      )}
    </svg>
  );
}
