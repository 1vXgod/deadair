/** Batteries belong to accounts, so leaving and coming back refills nothing. */
interface Owner {
  userId: string;
}

/** One battery per player, counted in seconds of use. */
export class Batteries {
  /** Seconds left; missing = full. */
  private readonly left = new Map<string, number>();

  constructor(private readonly size: { batterySeconds: number; rechargeSeconds: number }) {}

  /** All full again. */
  reset(): void {
    this.left.clear();
  }

  of({ userId }: Owner): number {
    return this.left.get(userId) ?? this.size.batterySeconds;
  }

  /** 0…1. */
  level(owner: Owner): number {
    return this.of(owner) / this.size.batterySeconds;
  }

  /** Whole percent, rounded up: 0 only when it really is empty. */
  percent(owner: Owner): number {
    return Math.ceil(100 * this.level(owner));
  }

  /** Returns what is left. */
  drain(owner: Owner, seconds: number): number {
    return this.set(owner, this.of(owner) - seconds);
  }

  /** So many seconds at a charging station. Returns what is in it now. */
  charge(owner: Owner, seconds: number): number {
    const { batterySeconds, rechargeSeconds } = this.size;
    return this.set(owner, this.of(owner) + (seconds * batterySeconds) / rechargeSeconds);
  }

  private set({ userId }: Owner, seconds: number): number {
    const left = Math.min(this.size.batterySeconds, Math.max(0, seconds));
    this.left.set(userId, left);
    return left;
  }
}
