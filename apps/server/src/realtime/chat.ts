import { CHAT_HISTORY_SIZE, CHAT_RATE_LIMIT } from '@deadair/shared';

/** Sliding-window limiter: at most `max` events per `windowMs` per key. */
export class SlidingWindowLimiter {
  private readonly events = new Map<string, number[]>();

  constructor(
    private readonly max: number = CHAT_RATE_LIMIT.max,
    private readonly windowMs: number = CHAT_RATE_LIMIT.windowMs,
  ) {}

  /** Records an attempt; returns false (and records nothing) when over the limit. */
  tryConsume(key: string, now: number): boolean {
    const times = (this.events.get(key) ?? []).filter((t) => t > now - this.windowMs);
    if (times.length >= this.max) {
      this.events.set(key, times);
      return false;
    }
    times.push(now);
    this.events.set(key, times);
    return true;
  }

  delete(key: string): void {
    this.events.delete(key);
  }
}

/** Fixed-size history kept in room memory for late joiners (not persisted). */
export class RingBuffer<T> {
  private readonly items: T[] = [];

  constructor(private readonly size: number = CHAT_HISTORY_SIZE) {}

  push(item: T): void {
    this.items.push(item);
    if (this.items.length > this.size) this.items.shift();
  }

  toArray(): T[] {
    return [...this.items];
  }
}
