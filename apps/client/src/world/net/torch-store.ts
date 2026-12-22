import { create } from 'zustand';

/** The player's own flashlight. */
interface TorchState {
  /** Answers the key at once; the server has the last word. */
  on: boolean;
  /** Percent, from the server. */
  battery: number;
}

const OFF: TorchState = { on: false, battery: 100 };
/** How long a key press counts more than what the server said before it knew. */
const PATIENCE_MS = 1000;

export const useTorchStore = create<TorchState>(() => OFF);

let asked: { on: boolean; at: number } | null = null;

/** The button. Returns what to tell the server; with an empty battery it stays dark. */
export function pressTorch(now = performance.now()): boolean {
  const { on, battery } = useTorchStore.getState();
  if (on || battery > 0) {
    asked = { on: !on, at: now };
    useTorchStore.setState({ on: !on });
  }
  return !on;
}

export function torchFromServer(server: TorchState, now = performance.now()) {
  if (asked && (asked.on === server.on || now - asked.at > PATIENCE_MS)) asked = null;
  const before = useTorchStore.getState();
  const next = { battery: server.battery, on: asked ? asked.on : server.on };
  if (next.on !== before.on || next.battery !== before.battery) useTorchStore.setState(next);
}

/** Off, for a new round or a new room. */
export function resetTorch() {
  asked = null;
  useTorchStore.setState(OFF);
}
