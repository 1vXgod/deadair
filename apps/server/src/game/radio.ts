import { RADIO, type GameView } from '@deadair/shared';
import { Batteries } from './batteries.js';
import type { RoundEvents, RoundPlayer } from './round.js';
import type { Chargeable } from './stations.js';

/**
 * The team's walkie-talkies: one channel, one battery per player. Part of a round (see
 * FacilityRound) and, like it, pure logic with an explicit clock. Whoever presses first gets the
 * channel; the audio itself never comes here.
 */
export class TeamRadio implements Chargeable {
  readonly batteries = new Batteries(RADIO);
  /** Users whose radio ran empty and hasn't been charged enough since. */
  private readonly off = new Set<string>();

  constructor(
    private readonly view: GameView,
    private readonly events: RoundEvents,
  ) {}

  /** A new round: full batteries and a free channel. */
  start(): void {
    this.batteries.reset();
    this.off.clear();
    this.view.radioSpeaker = '';
  }

  /** Can talk and be reached. */
  works(player: Pick<RoundPlayer, 'userId'>): boolean {
    return !this.off.has(player.userId);
  }

  /** The talk key went down. True when the channel is theirs. */
  press(player: RoundPlayer): boolean {
    const v = this.view;
    if (v.phase !== 'playing' || !player.connected) return false;
    if (v.radioSpeaker === player.id) return true;
    if (!this.works(player)) {
      this.events.notice(player.id, 'radio.empty');
      return false;
    }
    if (v.radioSpeaker !== '') {
      this.events.notice(player.id, 'radio.busy');
      return false;
    }
    v.radioSpeaker = player.id;
    return true;
  }

  /** The talk key went up, or whoever held it is gone. */
  release(playerId: string): void {
    if (this.view.radioSpeaker === playerId) this.view.radioSpeaker = '';
  }

  /** Talking drains the battery; listening is free. */
  tick(elapsed: number, players: Iterable<RoundPlayer>): void {
    const speaker = [...players].find((p) => p.connected && p.id === this.view.radioSpeaker);
    if (!speaker || this.batteries.drain(speaker, elapsed) > 0) return;
    this.off.add(speaker.userId);
    this.release(speaker.id);
    this.events.notice(speaker.id, 'radio.empty');
  }

  // At a charging station. It keeps the station while its owner talks, but doesn't charge then.

  wantsCharge(player: RoundPlayer): boolean {
    return this.batteries.level(player) < 1;
  }

  charge(player: RoundPlayer, elapsed: number): boolean {
    if (player.id === this.view.radioSpeaker) return false;
    const left = this.batteries.charge(player, elapsed);
    if (left >= RADIO.restartSeconds) this.off.delete(player.userId);
    return !this.wantsCharge(player);
  }
}
