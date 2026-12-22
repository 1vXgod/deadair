import { useEffect, useEffectEvent } from 'react';

/** Listens to key presses on the page (no repeats) for as long as `active` is true. */
export function useKeys(onKey: (event: KeyboardEvent) => void, active = true) {
  const handle = useEffectEvent((event: KeyboardEvent) => {
    if (!event.repeat) onKey(event);
  });
  useEffect(() => {
    if (!active) return;
    const listener = (event: KeyboardEvent) => handle(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [active]);
}

/** The digit on a key, whatever the keyboard layout. */
export function digitOf({ code }: KeyboardEvent): string | null {
  return /^(?:Digit|Numpad)(\d)$/.exec(code)?.[1] ?? null;
}
