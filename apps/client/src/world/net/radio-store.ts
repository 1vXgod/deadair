import { create } from 'zustand';

/** The player's own walkie-talkie. */
interface RadioState {
  /** Percent, from the server. */
  battery: number;
  /** False after it ran empty, until it has been charged again. */
  on: boolean;
}

export const FULL_RADIO: RadioState = { battery: 100, on: true };

export const useRadioStore = create<RadioState>(() => FULL_RADIO);

/** Tells React only about real changes. */
export function setRadio(next: RadioState) {
  const now = useRadioStore.getState();
  if (next.battery !== now.battery || next.on !== now.on) useRadioStore.setState(next);
}
