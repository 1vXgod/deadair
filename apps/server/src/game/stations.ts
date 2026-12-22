import {
  DEVICES,
  RADIO,
  STATION_SPOTS,
  stationCount,
  stationNear,
  stationPowered,
  walkingDistance,
  type Device,
  type GameView,
  type Station,
} from '@deadair/shared';
import type { Batteries } from './batteries.js';
import type { RoundEvents, RoundPlayer } from './round.js';

/** A device as a charging station sees it. */
export interface Chargeable {
  readonly batteries: Batteries;
  /** Not full, and not switched on in somebody's hand. */
  wantsCharge(player: RoundPlayer): boolean;
  /** Out of the hand and into the dock. */
  putAway?(player: RoundPlayer): void;
  /** So many seconds in the dock. True once it is full. */
  charge(player: RoundPlayer, elapsed: number): boolean;
}

/**
 * The charging stations. Each one charges one device of one player at a time: whoever comes
 * first has it until they walk away or have nothing left to charge, and has to choose between
 * talking and seeing. Without a choice the emptier device goes first.
 */
export class ChargingStations {
  constructor(
    private readonly view: GameView,
    private readonly events: RoundEvents,
    private readonly devices: Record<Device, Chargeable>,
  ) {}

  /** A new round: the level's stations, somewhere else than last time. */
  start(level: number, random: () => number): void {
    this.view.stations = pickStations(stationCount(level), random).map((spot) => ({
      spot,
      user: '',
      device: 'radio',
    }));
  }

  /** Gone or disconnected: nothing stays taken. */
  leave(playerId: string): void {
    for (const station of this.view.stations) if (station.user === playerId) station.user = '';
  }

  /** Someone at a station wants this device in it, not the other one. */
  choose(player: RoundPlayer, device: Device): void {
    if (this.view.phase !== 'playing' || !player.connected) return;
    const station = stationNear(this.view.stations, player.position);
    if (!station || !stationPowered(this.view, station)) return;
    if (station.user !== '' && station.user !== player.id) return;
    if (this.devices[device].batteries.level(player) >= 1) return;
    this.devices[device].putAway?.(player);
    station.user = player.id;
    station.device = device;
  }

  tick(elapsed: number, players: Iterable<RoundPlayer>): void {
    const present = [...players].filter((p) => p.connected);
    for (const station of this.view.stations) {
      const here = stationPowered(this.view, station)
        ? present.filter((p) => stationNear([station], p.position) !== undefined)
        : [];
      const first = here.find((p) => p.id === station.user && this.next(p));
      const user = first ?? here.find((p) => this.next(p));
      this.seat(station, user);
      if (!user || !this.devices[station.device].charge(user, elapsed)) continue;
      this.events.notice(user.id, `${station.device}.recharged`);
      // Now whoever is waiting; if nobody is, their other device.
      this.seat(station, here.find((p) => p !== user && this.next(p)) ?? user);
    }
  }

  /** What this player would charge: `current` as long as it needs it, else the emptier one. */
  private next(player: RoundPlayer, current?: Device): Device | undefined {
    const wanting = DEVICES.filter((device) => this.devices[device].wantsCharge(player));
    if (current && wanting.includes(current)) return current;
    const level = (device: Device) => this.devices[device].batteries.level(player);
    return wanting.sort((a, b) => level(a) - level(b))[0];
  }

  private seat(station: Station, user: RoundPlayer | undefined) {
    const device = user && this.next(user, user.id === station.user ? station.device : undefined);
    station.user = user && device ? user.id : '';
    station.device = device ?? 'radio';
  }
}

/** For every pair of spots: in different rooms, and a long walk apart? */
const farApart = STATION_SPOTS.map((from) =>
  STATION_SPOTS.map((to) => {
    if (from.room === to.room) return false;
    return (walkingDistance(from, to) ?? 0) >= RADIO.stationsApart;
  }),
);

/** Every way to place `count` stations: all in different rooms and a long walk apart. */
export function stationSets(count: number): number[][] {
  let sets: number[][] = [[]];
  for (let n = 0; n < count; n++) {
    sets = sets.flatMap((set) =>
      STATION_SPOTS.flatMap((_, spot) =>
        spot > (set.at(-1) ?? -1) && set.every((other) => farApart[other]![spot]!)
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
