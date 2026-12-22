import { create } from 'zustand';

const HINT_MS = 6000;

/** Whether the screen says which key helps against the dark. */
export const useTorchHint = create<{ shown: boolean }>(() => ({ shown: false }));

const given = new Set<string>();
let known = false;
let timer: ReturnType<typeof setTimeout> | undefined;

/**
 * The lights have failed around the player. They are told about F the first time: when they
 * arrive in a sector without mains power, and once more in their first blackout if they haven't
 * tried the key by then.
 */
export function lightsOut(why: 'mains' | 'blackout') {
  if (known || given.has(why)) return;
  given.add(why);
  useTorchHint.setState({ shown: true });
  clearTimeout(timer);
  timer = setTimeout(() => useTorchHint.setState({ shown: false }), HINT_MS);
}

/** They pressed F, so they know. */
export function torchUsed() {
  if (known) return;
  known = true;
  clearTimeout(timer);
  useTorchHint.setState({ shown: false });
}
