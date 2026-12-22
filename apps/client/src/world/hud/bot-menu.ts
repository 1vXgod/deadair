import { create } from 'zustand';

/** Development only: the list of orders for the test players is open, and has the number keys. */
export const useBotMenu = create<{ open: boolean }>(() => ({ open: false }));
