/**
 * Development-only network simulator, to see how the game feels on a bad connection. Enable with
 * /play?room=CODE&netsim=LATENCY_MS,LOSS (e.g. netsim=150,0.05): incoming positions of the others
 * and our own movement updates arrive LATENCY_MS late (±20%). The game's connection never loses
 * or reorders a message, so with the probability LOSS a message has to be sent again: it and
 * everything behind it come RESEND_MS later, all at once. Ignored in production builds.
 */
export interface NetSim {
  latencyMs: number;
  loss: number;
}

/** How long it takes until a lost packet is noticed and sent again. */
export const RESEND_MS = 200;

export function parseNetSim(search: string, dev: boolean): NetSim | null {
  if (!dev) return null;
  const raw = new URLSearchParams(search).get('netsim');
  if (!raw) return null;
  const [latency, loss] = raw.split(',').map(Number);
  const latencyMs = Number.isFinite(latency) ? Math.min(Math.max(latency ?? 0, 0), 2000) : 0;
  const lossRate = Number.isFinite(loss) ? Math.min(Math.max(loss ?? 0, 0), 0.9) : 0;
  return latencyMs > 0 || lossRate > 0 ? { latencyMs, loss: lossRate } : null;
}

/** One direction of the simulated connection. Without a simulation everything goes straight on. */
export class SlowLine {
  private readonly waiting: (() => void)[] = [];
  private busyUntil = 0;

  constructor(
    private readonly sim: NetSim | null,
    private readonly random: () => number = Math.random,
  ) {}

  send(deliver: () => void): void {
    const { sim, random } = this;
    if (!sim) return deliver();
    const now = performance.now();
    const jitter = sim.latencyMs * 0.2 * (random() * 2 - 1);
    const again = random() < sim.loss ? RESEND_MS : 0;
    // Nothing overtakes what was sent before it.
    this.busyUntil = Math.max(this.busyUntil, now + sim.latencyMs + jitter + again);
    this.waiting.push(deliver);
    setTimeout(() => this.waiting.shift()?.(), this.busyUntil - now);
  }
}
