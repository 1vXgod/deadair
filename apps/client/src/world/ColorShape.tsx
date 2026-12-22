import type { PuzzleColor } from '@deadair/shared';
import { useT, type MessageKey, type TranslateVars } from '../i18n';
import { COLOR_HEX, COLOR_SHAPES } from './color-shapes';

/** The shape of a colour next to its name. */
export function ColorShape({ color }: { color: PuzzleColor }) {
  const shape = COLOR_SHAPES[color];
  const fill = COLOR_HEX[color];
  return (
    <svg className="color-shape" viewBox="-6 -6 112 112" aria-hidden="true" data-shape={color}>
      {shape === 'circle' ? (
        <circle cx={50} cy={50} r={44} fill={fill} />
      ) : (
        <polygon points={shape.map((corner) => corner.join()).join(' ')} fill={fill} />
      )}
    </svg>
  );
}

/** A sentence in which {a}, {b} or {color} stand for colours: each with its shape and its name. */
export function ColorText({
  id,
  colors = {},
  vars,
}: {
  id: MessageKey;
  colors?: Record<string, PuzzleColor>;
  vars?: TranslateVars;
}) {
  const t = useT();
  return t(id, vars)
    .split(/(\{\w+\})/)
    .map((part, i) => {
      const color = colors[part.slice(1, -1)];
      if (!color) return part;
      return (
        <span key={i} className="color-name">
          <ColorShape color={color} />
          {t(`game.color.${color}`).toLowerCase()}
        </span>
      );
    });
}
