/**
 * Development-only network simulator, to check interpolation under bad conditions.
 * Enable with /play?room=CODE&netsim=LATENCY_MS,LOSS (e.g. netsim=150,0.05): incoming
 * remote-player samples and outgoing movement updates are delayed by LATENCY_MS
 * (±20% jitter) and dropped with probability LOSS. Ignored in production builds.
 */
export interface NetSim {
  latencyMs: number;
  loss: number;
}

export function parseNetSim(search: string, dev: boolean): NetSim | null {
  if (!dev) return null;
  const raw = new URLSearchParams(search).get('netsim');
  if (!raw) return null;
  const [latency, loss] = raw.split(',').map(Number);
  const latencyMs = Number.isFinite(latency) ? Math.min(Math.max(latency ?? 0, 0), 2000) : 0;
  const lossRate = Number.isFinite(loss) ? Math.min(Math.max(loss ?? 0, 0), 0.9) : 0;
  return latencyMs > 0 || lossRate > 0 ? { latencyMs, loss: lossRate } : null;
}

/** Runs `deliver` through the simulator (or immediately when it is off). */
export function simulate(sim: NetSim | null, deliver: () => void, random = Math.random): void {
  if (!sim) return deliver();
  if (random() < sim.loss) return;
  const jitter = sim.latencyMs * 0.2 * (random() * 2 - 1);
  setTimeout(deliver, Math.max(0, sim.latencyMs + jitter));
}
