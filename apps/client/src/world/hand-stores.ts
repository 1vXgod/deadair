import type { HoldId } from '@deadair/shared';
import { create } from 'zustand';
import type { Target } from './interaction';

/** What the crosshair is on, for the HUD prompt. */
export const useTargetStore = create<{ target: Target | null }>(() => ({ target: null }));

/** The control on which this player holds E right now. */
export const useHoldStore = create<{ holding: HoldId | null }>(() => ({ holding: null }));
