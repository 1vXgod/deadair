import {
  atLadder,
  DOCUMENT_SPOTS,
  DOOR_AUTO_CLOSE_MS,
  DOOR_CLEAR_DISTANCE,
  DOOR_IDS,
  DOOR_LOCKDOWN_MS,
  DOORS,
  DRAIN_SECONDS,
  dropPlace,
  EVAC_REQUIRED_SHARE,
  EYE_OFFSET,
  FLOOD_TIME_FACTOR,
  FUSE_SPOTS,
  GENERATOR_START_MS,
  GENERATOR_TRIP_MS,
  HEAVY_ITEMS,
  INCIDENT_MAX_MS,
  INCIDENT_MIN_MS,
  INCIDENTS,
  inExitZone,
  INTERACT_COOLDOWN_MS,
  INTERACT_POINTS,
  INTERACT_RANGE,
  INTERACT_SLACK,
  LOWER_FLOOR,
  lowestFloor,
  MAX_JUMP_HEIGHT,
  PLAYER_CENTER_Y,
  PUMP_SOLO_WINDOW_MS,
  PUMP_WINDOW_MS,
  ROUND_SECONDS_DEFAULT,
  SEQUENCE_LENGTH,
  SHUT_DOORS,
  shutOpenings,
  SLIDING_DOORS,
  SWITCH_COLORS,
  TRIP_FLOOD_SURGE,
  WATER_START,
  wayThrough,
  withinReach,
  type Announcement,
  type DoorId,
  type GameView,
  type InteractableId,
  type LossReason,
  type Notice,
  type Point3,
  type SwitchColor,
  type WorldEffect,
} from '@deadair/shared';
import { Flashlights } from './flashlights.js';
import { TeamRadio } from './radio.js';
import { ChargingStations } from './stations.js';

export interface RoundPlayer {
  /** Session id: one connection. */
  id: string;
  /** The account behind it, the same after leaving and coming back. */
  userId: string;
  /** Capsule centre, as last accepted by the movement validator. */
  position: Point3;
  /** Which way the body faces (radians), 0 is south. */
  facing?: number;
  connected: boolean;
}

/** What a round tells the outside world. The room turns these into network messages. */
export interface RoundEvents {
  announce(line: Announcement): void;
  effect(effect: WorldEffect): void;
  notice(playerId: string, notice: Notice): void;
  document(playerId: string, sequence: SwitchColor[]): void;
}

export interface RoundOptions {
  players: () => Iterable<RoundPlayer>;
  events: RoundEvents;
  /** Injected so tests are deterministic. */
  random?: () => number;
}

const TIME_WARNINGS = [120, 60, 30] as const;
const FLOOD_WARNINGS = [50, 75, 90] as const;

/**
 * One facility and its rounds: the only place where objectives are completed, timers run
 * and rounds are won or lost. Pure logic with an explicit clock: no networking, no
 * timers of its own. Players' requests come in through `interact` / `drop`; `tick`
 * advances time. Node runs these one at a time, so two requests can never interleave:
 * the first one to arrive takes the fuse and the second gets a notice.
 */
export class FacilityRound {
  readonly view: GameView = {
    phase: 'lobby',
    round: 0,
    roundSeconds: ROUND_SECONDS_DEFAULT,
    timeLeft: ROUND_SECONDS_DEFAULT,
    water: WATER_START,
    fuse: 'world',
    fuseHolder: '',
    fusePosition: { ...FUSE_SPOTS[0]! },
    documentSpot: 0,
    generator: 'noFuse',
    generatorProgress: 0,
    pump: 'noPower',
    valveEngaged: false,
    panelEngaged: false,
    exit: 'locked',
    doors: { ...SHUT_DOORS },
    radioSpeaker: '',
    stations: [],
    lossReason: 'none',
    duration: 0,
  };

  readonly radio: TeamRadio;
  readonly flashlights: Flashlights;
  readonly stations: ChargingStations;

  /** Secret: only sent to players who read the document. */
  private sequence: SwitchColor[] = [];
  private entered: SwitchColor[] = [];
  private startedAt = 0;
  private lastTickAt = 0;
  private generatorTimer = 0;
  private valve: { by: string; until: number } | null = null;
  private panel: { by: string; until: number } | null = null;
  private readonly doorTimers = Object.fromEntries(DOOR_IDS.map((id) => [id, 0])) as Record<
    DoorId,
    number
  >;
  private nextIncidentAt = 0;
  private readonly warned = new Set<string>();
  private readonly lastInteractAt = new Map<string, number>();
  private readonly random: () => number;

  constructor(private readonly options: RoundOptions) {
    this.random = options.random ?? Math.random;
    this.radio = new TeamRadio(this.view, options.events);
    this.flashlights = new Flashlights(this.view, options.events);
    this.stations = new ChargingStations(this.view, options.events, {
      radio: this.radio,
      flashlight: this.flashlights,
    });
  }

  /** For tests and server logs only; never put this in synced state. */
  get secretSequence(): readonly SwitchColor[] {
    return this.sequence;
  }

  setRoundSeconds(seconds: number): boolean {
    if (this.view.phase === 'playing') return false;
    this.view.roundSeconds = seconds;
    if (this.view.phase === 'lobby') this.view.timeLeft = seconds;
    return true;
  }

  start(now: number, level = 1): boolean {
    const v = this.view;
    if (v.phase === 'playing') return false;
    v.phase = 'playing';
    v.round += 1;
    v.timeLeft = v.roundSeconds;
    v.water = WATER_START;
    v.fuse = 'world';
    v.fuseHolder = '';
    const spot = this.pick(FUSE_SPOTS);
    v.fusePosition = { x: spot.x, y: spot.y, z: spot.z };
    v.documentSpot = Math.floor(this.random() * DOCUMENT_SPOTS.length);
    v.generator = 'noFuse';
    v.generatorProgress = 0;
    v.pump = 'noPower';
    v.exit = 'locked';
    v.lossReason = 'none';
    v.duration = 0;
    v.doors = { ...SHUT_DOORS };
    this.radio.start();
    this.flashlights.start();
    this.stations.start(level, this.random);
    this.sequence = this.createSequence();
    this.entered = [];
    this.setPumpControls(null, null);
    this.generatorTimer = 0;
    this.startedAt = now;
    this.lastTickAt = now;
    this.warned.clear();
    this.lastInteractAt.clear();
    this.scheduleIncident(now);
    this.options.events.announce('round.start');
    return true;
  }

  /** Back to the lobby (host's choice after a round, or everybody left). */
  toLobby(): boolean {
    if (this.view.phase === 'lobby') return false;
    this.view.phase = 'lobby';
    this.view.timeLeft = this.view.roundSeconds;
    this.view.fuseHolder = '';
    this.view.radioSpeaker = '';
    this.flashlights.stop();
    if (this.view.fuse === 'carried') this.view.fuse = 'world';
    return true;
  }

  // -------------------------------------------------------------------------
  // Player requests
  // -------------------------------------------------------------------------

  /** Returns true when the request was in range and handled (even if it was refused). */
  interact(playerId: string, target: InteractableId, now: number): boolean {
    if (this.view.phase !== 'playing') return false;
    const player = this.find(playerId);
    if (!player?.connected) return false;
    if (now - (this.lastInteractAt.get(playerId) ?? -Infinity) < INTERACT_COOLDOWN_MS) return false;
    if (!this.canReach(player.position, target)) return false;
    this.lastInteractAt.set(playerId, now);

    switch (target) {
      case 'door.generator':
      case 'door.control':
      case 'door.pump':
      case 'door.switchroom':
      case 'door.office':
      case 'door.pumpoffice':
        this.useDoor(playerId, target.slice(5) as DoorId, now);
        break;
      case 'door.hatch':
        this.useHatch(player);
        break;
      case 'fuse':
        this.takeFuse(playerId);
        break;
      case 'document':
        this.options.events.document(playerId, [...this.sequence]);
        break;
      case 'generator.fuse':
        this.installFuse(playerId);
        break;
      case 'generator.red':
      case 'generator.yellow':
      case 'generator.blue':
        this.pressSwitch(playerId, target.slice(10) as SwitchColor, now);
        break;
      case 'pump.valve':
      case 'pump.panel':
        this.usePump(playerId, target, now);
        break;
      case 'exit.override':
        this.overrideExit(playerId);
        break;
    }
    return true;
  }

  /** Carries something that rules out sprinting. */
  carriesHeavy(playerId: string): boolean {
    return HEAVY_ITEMS.fuse && this.view.fuse === 'carried' && this.view.fuseHolder === playerId;
  }

  /** Puts the carried fuse on the floor: at the player's feet, or below when over a railing. */
  drop(playerId: string): boolean {
    const v = this.view;
    if (v.fuse !== 'carried' || v.fuseHolder !== playerId) return false;
    const player = this.find(playerId);
    let metres = 0;
    if (player) {
      const { position } = player;
      v.fusePosition = dropPlace(position, player.facing ?? 0);
      metres = Math.max(0, position.y - PLAYER_CENTER_Y - v.fusePosition.y);
    }
    v.fuse = 'world';
    v.fuseHolder = '';
    this.options.events.effect({ kind: 'fuse.drop', by: playerId, metres });
    return true;
  }

  /** Call before removing a player, or when they disconnect: nothing leaves with them. */
  release(playerId: string): void {
    this.drop(playerId);
    this.radio.release(playerId);
    this.stations.leave(playerId);
    if (this.valve?.by === playerId || this.panel?.by === playerId) {
      this.setPumpControls(
        this.valve?.by === playerId ? null : this.valve,
        this.panel?.by === playerId ? null : this.panel,
      );
    }
    this.lastInteractAt.delete(playerId);
  }

  // -------------------------------------------------------------------------
  // Time
  // -------------------------------------------------------------------------

  tick(now: number): void {
    const v = this.view;
    if (v.phase !== 'playing') return;
    const elapsed = Math.max(0, now - this.lastTickAt) / 1000;
    this.lastTickAt = now;

    this.tickGenerator(now);
    this.tickPump(now);
    this.tickDoors(now);
    this.tickWater(elapsed);
    this.tickIncidents(now);
    for (const part of [this.radio, this.flashlights, this.stations]) {
      part.tick(elapsed, this.options.players());
    }

    const left = v.roundSeconds - (now - this.startedAt) / 1000;
    v.timeLeft = Math.max(0, Math.ceil(left));
    for (const mark of TIME_WARNINGS) {
      if (v.timeLeft <= mark && mark < v.roundSeconds) this.warnOnce(`time.${mark}`);
    }

    if (v.exit === 'open' && this.everyoneOut()) return this.finish('won', 'none', now);
    if (v.water >= 1) return this.finish('lost', 'flood', now);
    if (left <= 0) {
      const enough = v.exit === 'open' && this.shareOut() >= EVAC_REQUIRED_SHARE;
      return enough ? this.finish('won', 'none', now) : this.finish('lost', 'time', now);
    }
  }

  /** Players standing in the evacuation lift while it is open. */
  isOut(position: Point3): boolean {
    return this.view.exit === 'open' && inExitZone(position);
  }

  // -------------------------------------------------------------------------

  private canReach(position: Point3, target: InteractableId): boolean {
    const point = this.locate(target);
    if (!point) return false;
    const distance = Math.hypot(
      position.x - point.x,
      position.y + EYE_OFFSET - point.y,
      position.z - point.z,
    );
    if (distance > INTERACT_RANGE + INTERACT_SLACK) return false;
    // Nothing can be used through a wall, a floor or a shut door (except the door itself).
    const eye = { ...position, y: position.y + EYE_OFFSET };
    const door = target.startsWith('door.') ? (target.slice(5) as DoorId) : undefined;
    return withinReach(eye, point, shutOpenings(this.view), door);
  }

  /** Where something is right now; null when it is gone. */
  private locate(target: InteractableId): Point3 | null {
    switch (target) {
      case 'fuse':
        return this.view.fusePosition;
      case 'document':
        return DOCUMENT_SPOTS[this.view.documentSpot] ?? null;
      default:
        return INTERACT_POINTS[target];
    }
  }

  private useDoor(playerId: string, id: DoorId, now: number) {
    const doors = this.view.doors;
    if (doors[id] === 'locked') return this.options.events.notice(playerId, 'door.locked');
    if (doors[id] === 'open') {
      if (this.doorwayClear(id, 0.9)) doors[id] = 'closed';
      return;
    }
    doors[id] = 'open';
    this.doorTimers[id] = now + DOOR_AUTO_CLOSE_MS;
  }

  /** Bolted on the inside: only whoever comes down the shaft can open it, then it stays open. */
  private useHatch({ id, position }: RoundPlayer) {
    const doors = this.view.doors;
    if (doors.hatch === 'open') return;
    if (position.z < DOORS.hatch.z) doors.hatch = 'open';
    else this.options.events.notice(id, 'hatch.bolted');
  }

  private takeFuse(playerId: string) {
    const v = this.view;
    if (v.fuse !== 'world') {
      if (v.fuseHolder !== playerId) this.options.events.notice(playerId, 'fuse.taken');
      return;
    }
    v.fuse = 'carried';
    v.fuseHolder = playerId;
    this.options.events.notice(playerId, 'fuse.pickedUp');
    this.options.events.effect({ kind: 'fuse.pickup', by: playerId });
  }

  private installFuse(playerId: string) {
    const v = this.view;
    if (v.fuse === 'installed') {
      return this.options.events.notice(playerId, 'generator.hasFuse');
    }
    if (v.fuse !== 'carried' || v.fuseHolder !== playerId) {
      return this.options.events.notice(playerId, 'generator.notCarrying');
    }
    v.fuse = 'installed';
    v.fuseHolder = '';
    v.fusePosition = { ...INTERACT_POINTS['generator.fuse'] };
    v.generator = 'ready';
    this.options.events.effect({ kind: 'fuse.install', by: playerId });
  }

  private pressSwitch(playerId: string, color: SwitchColor, now: number) {
    const v = this.view;
    const { events } = this.options;
    if (v.generator === 'noFuse') return events.notice(playerId, 'generator.needsFuse');
    if (v.generator === 'tripped') return events.notice(playerId, 'generator.locked');
    if (v.generator !== 'ready') return events.notice(playerId, 'generator.busy');
    this.entered.push(color);
    v.generatorProgress = this.entered.length;
    events.effect({ kind: 'switch', color, by: playerId });
    if (this.entered.length < SEQUENCE_LENGTH) return;

    // Judged only once complete, so the panel never reveals which press was wrong.
    const correct = this.entered.every((c, i) => c === this.sequence[i]);
    this.entered = [];
    if (correct) {
      v.generator = 'starting';
      this.generatorTimer = now + GENERATOR_START_MS;
      events.announce('generator.starting');
    } else {
      v.generator = 'tripped';
      v.generatorProgress = 0;
      v.water = Math.min(1, v.water + TRIP_FLOOD_SURGE);
      this.generatorTimer = now + GENERATOR_TRIP_MS;
      events.announce('generator.tripped');
    }
  }

  private usePump(playerId: string, target: 'pump.valve' | 'pump.panel', now: number) {
    const v = this.view;
    const { events } = this.options;
    if (v.pump === 'noPower') return events.notice(playerId, 'pump.noPower');
    if (v.pump === 'running') return events.notice(playerId, 'pump.running');
    const solo = this.connected().length <= 1;
    const hold = { by: playerId, until: now + (solo ? PUMP_SOLO_WINDOW_MS : PUMP_WINDOW_MS) };
    const isValve = target === 'pump.valve';
    this.setPumpControls(isValve ? hold : this.valve, isValve ? this.panel : hold);
    events.effect({ kind: isValve ? 'valve' : 'panel', by: playerId });
    if (!this.valve || !this.panel) {
      if (!solo) events.notice(playerId, 'pump.needPartner');
      return;
    }
    if (this.valve.by === this.panel.by && !solo) {
      return events.notice(playerId, 'pump.needPartner');
    }
    v.pump = 'running';
    this.setPumpControls(null, null);
    this.refreshExit();
    events.announce('pumps.restored');
  }

  private overrideExit(playerId: string) {
    const v = this.view;
    if (v.exit === 'open') return this.options.events.notice(playerId, 'exit.open');
    if (v.exit === 'locked') return this.options.events.notice(playerId, 'exit.systemsOffline');
    v.exit = 'open';
    this.options.events.announce('exit.unlocked');
  }

  private refreshExit() {
    const v = this.view;
    if (v.exit === 'locked' && v.generator === 'running' && v.pump === 'running') v.exit = 'ready';
  }

  private tickGenerator(now: number) {
    const v = this.view;
    if (v.generator === 'starting' && now >= this.generatorTimer) {
      v.generator = 'running';
      if (v.pump === 'noPower') v.pump = 'standby';
      this.refreshExit();
      this.options.events.announce('power.restored');
    } else if (v.generator === 'tripped' && now >= this.generatorTimer) {
      v.generator = 'ready';
    }
  }

  private tickPump(now: number) {
    const valve = this.valve && this.valve.until > now ? this.valve : null;
    const panel = this.panel && this.panel.until > now ? this.panel : null;
    if (valve !== this.valve || panel !== this.panel) this.setPumpControls(valve, panel);
  }

  private setPumpControls(valve: typeof this.valve, panel: typeof this.panel) {
    this.valve = valve;
    this.panel = panel;
    this.view.valveEngaged = valve !== null;
    this.view.panelEngaged = panel !== null;
  }

  private tickDoors(now: number) {
    for (const id of SLIDING_DOORS) {
      const status = this.view.doors[id];
      if (status === 'locked' && now >= this.doorTimers[id]) this.view.doors[id] = 'closed';
      else if (
        status === 'open' &&
        now >= this.doorTimers[id] &&
        this.doorwayClear(id, DOOR_CLEAR_DISTANCE)
      ) {
        this.view.doors[id] = 'closed';
      }
    }
  }

  private tickWater(elapsed: number) {
    const v = this.view;
    if (v.pump === 'running') {
      v.water = Math.max(0, v.water - elapsed / DRAIN_SECONDS);
      return;
    }
    v.water = Math.min(1, v.water + elapsed / (v.roundSeconds * FLOOD_TIME_FACTOR));
    for (const mark of FLOOD_WARNINGS) {
      if (v.water * 100 >= mark) this.warnOnce(`flood.${mark}`);
    }
  }

  private tickIncidents(now: number) {
    if (now < this.nextIncidentAt) return;
    this.scheduleIncident(now);
    // Once the way out is open the pressure comes from the clock, not from bad luck.
    if (this.view.exit === 'open') return;
    const powered = this.view.generator === 'running';
    const incident = this.pick(INCIDENTS.filter((i) => !(powered && i === 'blackout')));
    const { events } = this.options;
    if (incident === 'lockdown') {
      const candidates = SLIDING_DOORS.filter(
        (id) => this.view.doors[id] === 'closed' || this.doorwayClear(id, DOOR_CLEAR_DISTANCE),
      );
      if (candidates.length === 0) return;
      const id = this.pick(candidates);
      this.view.doors[id] = 'locked';
      this.doorTimers[id] = now + DOOR_LOCKDOWN_MS;
      events.effect({ kind: 'incident', incident, durationMs: DOOR_LOCKDOWN_MS });
    } else {
      const durationMs = incident === 'tremor' ? 3_500 : incident === 'blackout' ? 7_000 : 9_000;
      events.effect({ kind: 'incident', incident, durationMs });
    }
    events.announce(`incident.${incident}`);
  }

  private scheduleIncident(now: number) {
    this.nextIncidentAt =
      now + INCIDENT_MIN_MS + this.random() * (INCIDENT_MAX_MS - INCIDENT_MIN_MS);
  }

  private finish(phase: 'won' | 'lost', reason: LossReason, now: number) {
    const v = this.view;
    v.phase = phase;
    v.lossReason = reason;
    v.radioSpeaker = '';
    this.flashlights.stop();
    v.duration = Math.min(v.roundSeconds, Math.round((now - this.startedAt) / 1000));
    if (v.fuse === 'carried') {
      v.fuse = 'world';
      v.fuseHolder = '';
    }
    this.options.events.announce(
      phase === 'won' ? 'round.won' : reason === 'flood' ? 'round.lost.flood' : 'round.lost.time',
    );
  }

  private warnOnce(line: Announcement) {
    if (this.warned.has(line)) return;
    this.warned.add(line);
    this.options.events.announce(line);
  }

  private connected(): RoundPlayer[] {
    return [...this.options.players()].filter((p) => p.connected);
  }

  private everyoneOut(): boolean {
    const players = this.connected();
    return players.length > 0 && players.every((p) => inExitZone(p.position));
  }

  private shareOut(): number {
    const players = this.connected();
    if (players.length === 0) return 0;
    return players.filter((p) => inExitZone(p.position)).length / players.length;
  }

  private doorwayClear(id: DoorId, distance: number): boolean {
    const d = DOORS[id];
    for (const { position: p } of this.options.players()) {
      const otherFloor = Math.abs(p.y - PLAYER_CENTER_Y - d.y) > 2.5;
      if (!otherFloor && Math.hypot(p.x - d.x, p.z - d.z) < distance) return false;
    }
    return true;
  }

  private find(playerId: string): RoundPlayer | undefined {
    for (const p of this.options.players()) if (p.id === playerId) return p;
    return undefined;
  }

  /** Never the same switch twice in a row, so every press visibly moves another lever. */
  private createSequence(): SwitchColor[] {
    const out: SwitchColor[] = [];
    while (out.length < SEQUENCE_LENGTH) {
      out.push(this.pick(SWITCH_COLORS.filter((c) => c !== out.at(-1))));
    }
    return out;
  }

  private pick<T>(items: readonly T[]): T {
    return items[Math.min(items.length - 1, Math.floor(this.random() * items.length))]!;
  }
}

/** How far below a floor someone's feet may be reported: slopes, rounding, soft landings. */
const SINK = 0.6;

/**
 * Movement check: inside the building, and only through openings that aren't shut. Nobody gets
 * through a floor or a wall, and nobody climbs the ladder with full hands.
 */
export function facilityMoveError(
  round: FacilityRound,
  from: Point3,
  to: Point3,
  heavy = false,
): 'out_of_bounds' | 'blocked' | null {
  const feet = to.y - PLAYER_CENTER_Y;
  const floor = lowestFloor(to.x, to.z, 0.3);
  if (floor === null || feet < floor - SINK) return 'out_of_bounds';
  const way = wayThrough(from, to);
  if (way === null) return 'blocked';
  if (way !== 'room' && way !== 'well' && shutOpenings(round.view).has(way)) return 'blocked';
  const climbs =
    atLadder(to) && to.y > from.y + 0.01 && feet > LOWER_FLOOR + MAX_JUMP_HEIGHT + SINK;
  return heavy && climbs ? 'blocked' : null;
}
