import { SYMBOL_LINE, SYMBOLS } from './symbols';

/** One symbol of the relay puzzle, as large as its container. */
export function SymbolIcon({ id }: { id: number }) {
  const { line, fill } = SYMBOLS[id]!;
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" data-symbol={id}>
      {fill && <path d={fill} fill="currentColor" />}
      <path
        d={line}
        fill="none"
        stroke="currentColor"
        strokeWidth={SYMBOL_LINE}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}
