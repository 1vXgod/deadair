import { FLASHLIGHT, type GameView } from '@deadair/shared';
import { Batteries } from './batteries.js';
import type { RoundEvents, RoundPlayer } from './round.js';
import type { Chargeable } from './stations.js';

/**
 * Everybody's flashlight: who has theirs on, and how much light is left in it. Off until its
 * owner presses the button. How it looks is up to the clients; whether it shines is decided here.
 */
export class Flashlights implements Chargeable {
  readonly batteries = new Batteries(FLASHLIGHT);
  /** Session ids. */
  private readonly on = new Set<string>();
  /** On at any moment since the last tick, so flicking the switch very fast saves nothing. */
  private readonly used = new Set<string>();

  constructor(
    private readonly view: GameView,
    private readonly events: RoundEvents,
  ) {}

  /** A new round: full batteries, all off. */
  start(): void {
    this.batteries.reset();
    this.stop();
  }

  /** All off: the round is over. */
  stop(): void {
    this.on.clear();
    this.used.clear();
  }

  isOn({ id }: Pick<RoundPlayer, 'id'>): boolean {
    return this.on.has(id);
  }

  /** The button. An empty one stays dark. */
  switch(player: RoundPlayer, on: boolean): void {
    if (!on) {
      this.on.delete(player.id);
      return;
    }
    if (this.view.phase !== 'playing' || !player.connected) return;
    if (this.batteries.of(player) <= 0) {
      this.events.notice(player.id, 'flashlight.empty');
      return;
    }
    this.on.add(player.id);
    this.used.add(player.id);
  }

  tick(elapsed: number, players: Iterable<RoundPlayer>): void {
    const present = new Map([...players].map((p) => [p.id, p]));
    for (const id of this.used) {
      const player = present.get(id);
      if (!player) this.on.delete(id);
      // Somebody who lost the connection gets it back as it was.
      if (!player?.connected) continue;
      if (this.batteries.drain(player, elapsed) > 0 || !this.on.delete(id)) continue;
      this.events.notice(id, 'flashlight.empty');
    }
    this.used.clear();
    for (const id of this.on) this.used.add(id);
  }

  // At a charging station: only while it is off.

  wantsCharge(player: RoundPlayer): boolean {
    return !this.isOn(player) && this.batteries.level(player) < 1;
  }

  putAway(player: RoundPlayer): void {
    this.on.delete(player.id);
  }

  charge(player: RoundPlayer, elapsed: number): boolean {
    this.batteries.charge(player, elapsed);
    return !this.wantsCharge(player);
  }
}
