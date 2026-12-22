import {
  RADIO,
  STATION_SPOTS,
  stationCount,
  stationNear,
  stationsPowered,
  wayRound,
  type GameView,
} from '@deadair/shared';
import type { RoundEvents, RoundPlayer } from './round.js';

/**
 * The team's walkie-talkies: one channel, one battery per player, and the charging stations.
 * Part of a round (see FacilityRound) and, like it, pure logic with an explicit clock.
 * Whoever presses first gets the channel; the audio itself never comes here.
 */
export class TeamRadio {
  /** Seconds of talking left, by user: leaving and coming back refills nothing. Missing = full. */
  private readonly batteries = new Map<string, number>();
  /** Users whose radio ran empty and hasn't been charged enough since. */
  private readonly off = new Set<string>();

  constructor(
    private readonly view: GameView,
    private readonly events: RoundEvents,
  ) {}

  /** A new round: full batteries, and the level's charging stations somewhere else. */
  start(level: number, random: () => number): void {
    this.batteries.clear();
    this.off.clear();
    this.view.radioSpeaker = '';
    this.view.stations = pickStations(stationCount(level), random).map((spot) => ({
      spot,
      user: '',
    }));
  }

  battery(player: Pick<RoundPlayer, 'userId'>): number {
    return this.batteries.get(player.userId) ?? RADIO.batterySeconds;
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

  /** The talk key went up. */
  release(playerId: string): void {
    if (this.view.radioSpeaker === playerId) this.view.radioSpeaker = '';
  }

  /** Gone or disconnected: nothing stays taken. */
  leave(playerId: string): void {
    this.release(playerId);
    for (const station of this.view.stations) if (station.user === playerId) station.user = '';
  }

  tick(elapsed: number, players: Iterable<RoundPlayer>): void {
    const present = [...players].filter((p) => p.connected);
    const speaker = present.find((p) => p.id === this.view.radioSpeaker);
    if (speaker) this.drain(speaker, elapsed);
    this.charge(elapsed, present);
  }

  private drain(speaker: RoundPlayer, elapsed: number) {
    const left = Math.max(0, this.battery(speaker) - elapsed);
    this.batteries.set(speaker.userId, left);
    if (left > 0) return;
    this.off.add(speaker.userId);
    this.release(speaker.id);
    this.events.notice(speaker.id, 'radio.empty');
  }

  /**
   * Whoever comes first has the station until they walk away or are full. It stays theirs
   * while they talk, but doesn't charge meanwhile.
   */
  private charge(elapsed: number, players: RoundPlayer[]) {
    const powered = stationsPowered(this.view);
    for (const station of this.view.stations) {
      const wants = (p: RoundPlayer) =>
        powered &&
        this.battery(p) < RADIO.batterySeconds &&
        stationNear([station], p.position) !== undefined;
      const user =
        players.find((p) => p.id === station.user && wants(p)) ?? players.find((p) => wants(p));
      station.user = user?.id ?? '';
      if (!user || user.id === this.view.radioSpeaker) continue;
      const gained = (elapsed * RADIO.batterySeconds) / RADIO.rechargeSeconds;
      const left = Math.min(RADIO.batterySeconds, this.battery(user) + gained);
      this.batteries.set(user.userId, left);
      if (left >= RADIO.restartSeconds) this.off.delete(user.userId);
      if (left < RADIO.batterySeconds) continue;
      station.user = '';
      this.events.notice(user.id, 'radio.recharged');
    }
  }
}

/** Every way to place `count` stations: all in different rooms and a long walk apart. */
export function stationSets(count: number): number[][] {
  const farApart = (a: number, b: number) => {
    const from = STATION_SPOTS[a]!;
    const to = STATION_SPOTS[b]!;
    const way = wayRound(from, to, new Set());
    return from.room !== to.room && way !== null && way.length >= RADIO.stationsApart;
  };
  let sets: number[][] = [[]];
  for (let n = 0; n < count; n++) {
    sets = sets.flatMap((set) =>
      STATION_SPOTS.flatMap((_, spot) =>
        spot > (set.at(-1) ?? -1) && set.every((other) => farApart(other, spot))
          ? [[...set, spot]]
          : [],
      ),
    );
  }
  return sets;
}

function pickStations(count: number, random: () => number): number[] {
  const sets = stationSets(count);
  return sets[Math.min(sets.length - 1, Math.floor(random() * sets.length))] ?? [];
}
