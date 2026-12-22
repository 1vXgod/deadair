import { create } from 'zustand';
import type { Target } from './interaction';

/** What the crosshair is on, for the HUD prompt. */
export const useTargetStore = create<{ target: Target | null }>(() => ({ target: null }));

/** Local torch switch; mirrored to the server so the others see the beam. */
export const useTorchStore = create<{ on: boolean }>(() => ({ on: false }));
