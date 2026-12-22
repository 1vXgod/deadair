import {
  atLadder,
  CLOCK_FLOOR,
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
  FUEL_MAX,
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
  KEYPAD,
  LOWER_FLOOR,
  lowestFloor,
  MAX_JUMP_HEIGHT,
  MIN_PLAYERS,
  PLANS_REMEMBERED,
  PLAYER_CENTER_Y,
  RELAYS,
  ROUND_SECONDS_DEFAULT,
  SEQUENCE_LENGTH,
  SHUT_DOORS,
  shutOpenings,
  SLIDING_DOORS,
  TRIP_FLOOD_SURGE,
  WATER_START,
  wayThrough,
  withinReach,
  WORKER_SPOTS,
  type Announcement,
  type ButtonColor,
  type ComputerAction,
  type DocumentPayload,
  type DoorId,
  type GameView,
  type HoldId,
  type InteractableId,
  type LossReason,
  type Notice,
  type PanelId,
  type Point3,
  type RoomId,
  type ScreenPayload,
  type Speech,
  type SwitchColor,
  type WorkerAction,
  type WorldEffect,
} from '@deadair/shared';
import { Flashlights } from './flashlights.js';
import { Hints } from './hints.js';
import type { TaskHost } from './host.js';
import { createPlan, nextPlan, type RoundPlan } from './plan.js';
import { Pumps } from './pumps.js';
import { createRows, rowsSolved } from './puzzles/relays.js';
import { TeamRadio } from './radio.js';
import { newSeed, pick } from './random.js';
import { ChargingStations } from './stations.js';
import { Terminal } from './terminal.js';
import { InjuredWorker } from './worker.js';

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
  /** `room`: what a hint is about. */
  announce(line: Announcement, room?: RoomId): void;
  effect(effect: WorldEffect): void;
  notice(playerId: string, notice: Notice): void;
  document(playerId: string, document: DocumentPayload): void;
  /** Something to work on opens in front of a player, or closes. */
  panel(playerId: string, panel: PanelId | null): void;
  /** The computer as this player sees it; null when they are not in front of it any more. */
  screen(playerId: string, screen: ScreenPayload | null): void;
  /** The needle of the gauge, only for players who can see it. */
  gauge(playerId: string, pressure: number): void;
  /** The injured worker, only for players nearby. */
  speech(playerId: string, speech: Speech): void;
}

export interface RoundOptions {
  players: () => Iterable<RoundPlayer>;
  events: RoundEvents;
  /** Where the seed of a round comes from. Tests hand in their own. */
  seed?: () => number;
  /** Players needed to start. */
  minPlayers?: number;
  botsAllowed?: boolean;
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
    practice: false,
    minPlayers: MIN_PLAYERS,
    botsAllowed: false,
    setup: null,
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
    fuel: 1,
    cooling: false,
    powerCut: false,
    pump: 'noPower',
    valveEngaged: false,
    panelEngaged: false,
    pumpProgress: 0,
    solo: false,
    relays: false,
    relaysLocked: false,
    computer: 'off',
    worker: 'waiting',
    workerLife: 1,
    workerAsked: false,
    workerShaft: false,
    workerTopic: null,
    medkit: 'world',
    medkitHolder: '',
    medkitPosition: { x: 0, y: 0, z: 0 },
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

  readonly pumps: Pumps;
  readonly terminal: Terminal;
  readonly worker: InjuredWorker;
  private readonly hints: Hints;

  /** Secret: rules and answers. Only what a player reads is sent, and only to them. */
  private current: RoundPlan = createPlan(0);
  private readonly recent: RoundPlan[] = [];
  /** Seconds won and lost: the injured worker, wrong relays, hints. */
  private bonus = 0;
  private now = 0;
  /** The breaker is out until then. */
  private breakerUntil = 0;
  private keypadLockedUntil = 0;
  private documentRead = false;
  private entered: SwitchColor[] = [];
  private startedAt = 0;
  private lastTickAt = 0;
  private generatorTimer = 0;
  private readonly doorTimers = Object.fromEntries(DOOR_IDS.map((id) => [id, 0])) as Record<
    DoorId,
    number
  >;
  private nextIncidentAt = 0;
  private readonly warned = new Set<string>();
  private readonly lastInteractAt = new Map<string, number>();

  constructor(private readonly options: RoundOptions) {
    this.view.minPlayers = options.minPlayers ?? MIN_PLAYERS;
    this.view.botsAllowed = options.botsAllowed ?? false;
    this.radio = new TeamRadio(this.view, options.events);
    this.flashlights = new Flashlights(this.view, options.events);
    this.stations = new ChargingStations(this.view, options.events, {
      radio: this.radio,
      flashlight: this.flashlights,
    });
    const plan = () => this.current;
    const host: TaskHost = {
      view: this.view,
      events: options.events,
      get plan() {
        return plan();
      },
      players: () => [...options.players()],
      canReach: ({ position }, target) => this.canReach(position, target),
      changeClock: (seconds, why) => this.changeClock(seconds, why),
      progress: () => this.hints.progress(this.now),
      flood: (share) => this.flood(share),
    };
    this.pumps = new Pumps(host);
    this.terminal = new Terminal(host);
    this.worker = new InjuredWorker(host, (topic) => {
      const v = this.view;
      if (topic === 'pressure') return v.pump !== 'running';
      if (topic === 'password') return !this.terminal.isOpen && v.pump !== 'running';
      return v.setup?.start === 'manual' && !['starting', 'running'].includes(v.generator);
    });
    this.hints = new Hints(host, () => this.terminal.isOpen);
  }

  /** For tests and server logs only; never put this in synced state. */
  get plan(): RoundPlan {
    return this.current;
  }

  setRoundSeconds(seconds: number): boolean {
    if (this.view.phase === 'playing') return false;
    this.view.roundSeconds = seconds;
    if (this.view.phase === 'lobby') this.view.timeLeft = seconds;
    return true;
  }

  /** Null: it has started. `practice` is for learning alone: no clock and no flood. */
  start(now: number, { level = 1, practice = false } = {}): 'playing' | 'tooFew' | null {
    const v = this.view;
    if (v.phase === 'playing') return 'playing';
    if (!practice && this.connected().length < v.minPlayers) return 'tooFew';
    this.current = nextPlan(this.options.seed ?? newSeed, v.roundSeconds, this.recent);
    this.recent.push(this.current);
    if (this.recent.length > PLANS_REMEMBERED) this.recent.shift();
    v.setup = structuredClone(this.current.setup);
    v.practice = practice;
    v.phase = 'playing';
    v.round += 1;
    v.timeLeft = practice ? 0 : v.roundSeconds;
    v.water = WATER_START;
    v.fuse = 'world';
    v.fuseHolder = '';
    const spot = FUSE_SPOTS[this.current.fuseSpot]!;
    v.fusePosition = { x: spot.x, y: spot.y, z: spot.z };
    v.documentSpot = this.current.documentSpot;
    v.generator = 'noFuse';
    v.generatorProgress = 0;
    v.fuel = 1;
    v.cooling = false;
    v.powerCut = false;
    v.relays = false;
    v.relaysLocked = false;
    v.pump = 'noPower';
    v.exit = 'locked';
    v.lossReason = 'none';
    v.duration = 0;
    v.doors = { ...SHUT_DOORS };
    this.radio.start();
    this.flashlights.start();
    this.stations.start(level, this.current.random);
    this.entered = [];
    this.bonus = 0;
    this.now = now;
    this.breakerUntil = 0;
    this.keypadLockedUntil = 0;
    this.documentRead = false;
    this.pumps.start();
    this.terminal.start();
    this.worker.start();
    this.hints.start(now);
    this.generatorTimer = 0;
    this.startedAt = now;
    this.lastTickAt = now;
    this.warned.clear();
    this.lastInteractAt.clear();
    this.scheduleIncident(now);
    this.options.events.announce('round.start');
    return null;
  }

  /** Back to the lobby (host's choice after a round or in practice, or everybody left). */
  toLobby(): boolean {
    if (this.view.phase === 'lobby') return false;
    this.view.phase = 'lobby';
    this.view.practice = false;
    this.view.medkitHolder = '';
    this.terminal.clear();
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
        this.readDocument(playerId);
        break;
      case 'generator.fuse':
        this.installFuse(playerId);
        break;
      case 'generator.red':
      case 'generator.yellow':
      case 'generator.blue':
        this.pressSwitch(playerId, target.slice(10) as SwitchColor, now);
        break;
      case 'generator.fuel':
      case 'generator.cooling':
        this.setMachine(playerId, target);
        break;
      case 'start.green':
      case 'start.white':
      case 'start.red':
        this.pressStart(playerId, target.slice(6) as ButtonColor, now);
        break;
      case 'pump.lever':
        this.pumps.pullLever(playerId, now);
        break;
      case 'relays':
        if (!this.view.relays) this.options.events.panel(playerId, 'relays');
        break;
      case 'keypad':
        if (this.view.doors.hatch !== 'open') this.options.events.panel(playerId, 'keypad');
        break;
      case 'computer':
        this.terminal.use(player);
        break;
      case 'medkit':
        this.worker.takeMedkit(player);
        break;
      // Held, not pressed: see `hold`. And the worker is asked by name: see `askWorker`.
      case 'pump.valve':
      case 'pump.left':
      case 'pump.right':
      case 'pump.panel':
      case 'worker':
        return false;
      case 'exit.override':
        this.overrideExit(playerId);
        break;
    }
    return true;
  }

  /** E is held down on one of the pumps' controls, or let go. */
  hold(playerId: string, target: HoldId | null): void {
    this.pumps.hold(playerId, target);
  }

  /** One cable per row. All three are checked together and nobody learns which one was wrong. */
  connectRelays(playerId: string, picks: readonly (readonly [number, number])[], now: number) {
    const v = this.view;
    const player = this.find(playerId);
    if (v.phase !== 'playing' || v.relays || !v.setup || !player?.connected) return;
    if (!this.canReach(player.position, 'relays')) return;
    const { events } = this.options;
    if (v.relaysLocked) return events.notice(playerId, 'relays.locked');
    if (rowsSolved(v.setup.wall, v.setup.rows, picks)) {
      v.relays = true;
      this.hints.progress(now);
      this.refreshExit();
      events.effect({ kind: 'control', at: 'relays', by: playerId });
      events.announce('relays.done');
      for (const p of this.connected()) events.panel(p.id, null);
      return;
    }
    v.setup = { ...v.setup, rows: createRows(this.current.random, v.setup.wall) };
    events.effect({ kind: 'breaker' });
    events.announce('relays.wrong');
    // Also without power: nobody gets through all the answers just by trying.
    v.relaysLocked = true;
    v.powerCut = v.generator === 'running';
    this.breakerUntil = now + RELAYS.powerCutSeconds * 1000;
    this.changeClock(-RELAYS.penaltySeconds, 'relays');
  }

  /** The code lock on the outside of the hatch. */
  enterCode(playerId: string, code: string, now: number) {
    const { doors, phase } = this.view;
    const player = this.find(playerId);
    if (phase !== 'playing' || doors.hatch === 'open' || !player?.connected) return;
    if (!this.canReach(player.position, 'keypad')) return;
    const { events } = this.options;
    if (now < this.keypadLockedUntil) return events.notice(playerId, 'keypad.locked');
    const ok = code === this.current.shaftCode;
    events.effect({ kind: 'keypad', ok });
    if (ok) {
      doors.hatch = 'open';
      events.panel(playerId, null);
    } else {
      this.keypadLockedUntil = now + KEYPAD.lockSeconds * 1000;
      events.notice(playerId, 'keypad.wrong');
    }
  }

  useComputer(playerId: string, action: ComputerAction, now: number) {
    if (this.view.phase === 'playing') this.terminal.act(playerId, action, now);
  }

  askWorker(playerId: string, action: WorkerAction) {
    const player = this.find(playerId);
    if (this.view.phase === 'playing' && player?.connected) this.worker.act(player, action);
  }

  /** Carries something that rules out sprinting. */
  carriesHeavy(playerId: string): boolean {
    return HEAVY_ITEMS.fuse && this.view.fuse === 'carried' && this.view.fuseHolder === playerId;
  }

  /**
   * Puts down what somebody carries, the fuse first: at their feet, or on the floor below when
   * they hold it over a railing.
   */
  drop(playerId: string): boolean {
    const player = this.find(playerId);
    return this.dropFuse(playerId, player) || (player ? this.worker.dropMedkit(player) : false);
  }

  private dropFuse(playerId: string, player: RoundPlayer | undefined): boolean {
    const v = this.view;
    if (v.fuse !== 'carried' || v.fuseHolder !== playerId) return false;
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
    this.dropFuse(playerId, this.find(playerId));
    this.radio.release(playerId);
    this.stations.leave(playerId);
    this.pumps.release(playerId);
    this.terminal.leave(playerId);
    this.worker.release(playerId);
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
    this.now = now;

    this.tickGenerator(now);
    this.pumps.tick(now, elapsed);
    this.refreshExit();
    this.tickDoors(now);
    this.tickWater(elapsed);
    if (!v.practice) this.tickIncidents(now);
    this.terminal.tick(now);
    this.worker.tick(elapsed);
    for (const part of [this.radio, this.flashlights, this.stations]) {
      part.tick(elapsed, this.options.players());
    }

    if (v.practice) {
      v.timeLeft = Math.min(65_535, Math.floor((now - this.startedAt) / 1000));
      this.hints.tick(now);
      if (v.exit === 'open' && this.everyoneOut()) this.finish('won', 'none', now);
      return;
    }

    const left = this.secondsLeft(now);
    v.timeLeft = Math.max(0, Math.ceil(left));
    this.hints.tick(now);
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

  private secondsLeft(now: number): number {
    return this.view.roundSeconds + this.bonus - (now - this.startedAt) / 1000;
  }

  /** Never below a minute: only time itself does that. */
  private changeClock(seconds: number, why: 'saved' | 'dead' | 'relays' | 'hint') {
    if (this.view.practice) return;
    const left = this.secondsLeft(this.now);
    const change =
      seconds > 0 ? seconds : Math.max(seconds, Math.min(0, Math.ceil(CLOCK_FLOOR - left)));
    this.bonus += change;
    this.view.timeLeft = Math.max(0, Math.ceil(left + change));
    this.options.events.effect({ kind: 'clock', seconds: change, why });
  }

  private flood(share: number) {
    if (!this.view.practice) this.view.water = Math.min(1, this.view.water + share);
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
      case 'worker':
        return WORKER_SPOTS[this.current.setup.worker.spot] ?? null;
      case 'medkit':
        return this.view.medkitPosition;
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
    this.hints.progress(this.now);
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
    this.hints.progress(this.now);
    this.options.events.effect({ kind: 'fuse.install', by: playerId });
  }

  private readDocument(playerId: string) {
    const { setup, sequence, manual } = this.current;
    if (!this.documentRead) this.hints.progress(this.now);
    this.documentRead = true;
    this.options.events.document(
      playerId,
      setup.start === 'manual'
        ? { kind: 'manual', manual: structuredClone(manual) }
        : { kind: 'sheet', sequence: [...sequence] },
    );
  }

  /** Why the generator can't be started right now, if it can't. */
  private startProblem(): Notice | null {
    const { generator } = this.view;
    if (generator === 'noFuse') return 'generator.needsFuse';
    if (generator === 'tripped') return 'generator.locked';
    return generator === 'ready' ? null : 'generator.busy';
  }

  /** The dial and the lever move with or without a fuse, as long as it isn't running. */
  private setMachine(playerId: string, target: 'generator.fuel' | 'generator.cooling') {
    const v = this.view;
    if (this.current.setup.start !== 'manual') return;
    if (v.generator === 'starting' || v.generator === 'running') return;
    if (target === 'generator.fuel') v.fuel = (v.fuel % FUEL_MAX) + 1;
    else v.cooling = !v.cooling;
    this.options.events.effect({ kind: 'control', at: target, by: playerId });
  }

  private pressStart(playerId: string, button: ButtonColor, now: number) {
    if (this.current.setup.start !== 'manual') return;
    const problem = this.startProblem();
    if (problem) return this.options.events.notice(playerId, problem);
    const { fuel, cooling, button: right } = this.current.settings;
    this.options.events.effect({ kind: 'control', at: `start.${button}`, by: playerId });
    this.judgeStart(
      this.view.fuel === fuel && this.view.cooling === cooling && button === right,
      now,
    );
  }

  /** One wrong setting is enough for a bang, and nobody learns which one it was. */
  private judgeStart(correct: boolean, now: number) {
    const v = this.view;
    const { events } = this.options;
    if (correct) {
      v.generator = 'starting';
      this.generatorTimer = now + GENERATOR_START_MS;
      events.announce('generator.starting');
    } else {
      v.generator = 'tripped';
      v.generatorProgress = 0;
      this.flood(TRIP_FLOOD_SURGE);
      this.generatorTimer = now + GENERATOR_TRIP_MS;
      events.effect({ kind: 'bang' });
      events.announce('generator.tripped');
    }
  }

  private pressSwitch(playerId: string, color: SwitchColor, now: number) {
    const v = this.view;
    const { events } = this.options;
    if (this.current.setup.start !== 'sheet') return;
    const problem = this.startProblem();
    if (problem) return events.notice(playerId, problem);
    this.entered.push(color);
    v.generatorProgress = this.entered.length;
    events.effect({ kind: 'switch', color, by: playerId });
    if (this.entered.length < SEQUENCE_LENGTH) return;

    // Judged only once complete, so the panel never reveals which press was wrong.
    const correct = this.entered.every((c, i) => c === this.current.sequence[i]);
    this.entered = [];
    this.judgeStart(correct, now);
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
    if (v.exit !== 'locked' || !v.relays) return;
    if (v.generator === 'running' && v.pump === 'running') v.exit = 'ready';
  }

  private tickGenerator(now: number) {
    const v = this.view;
    if (v.generator === 'starting' && now >= this.generatorTimer) {
      v.generator = 'running';
      if (v.pump === 'noPower') v.pump = 'standby';
      this.hints.progress(now);
      this.refreshExit();
      this.options.events.announce('power.restored');
    } else if (v.generator === 'tripped' && now >= this.generatorTimer) {
      v.generator = 'ready';
    }
    if (v.relaysLocked && now >= this.breakerUntil) v.relaysLocked = v.powerCut = false;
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
    if (v.practice) return;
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
      now + INCIDENT_MIN_MS + this.current.random() * (INCIDENT_MAX_MS - INCIDENT_MIN_MS);
  }

  private finish(phase: 'won' | 'lost', reason: LossReason, now: number) {
    const v = this.view;
    v.phase = phase;
    v.lossReason = reason;
    v.radioSpeaker = '';
    this.flashlights.stop();
    this.terminal.clear();
    for (const p of this.connected()) {
      this.options.events.panel(p.id, null);
      this.worker.release(p.id);
    }
    v.duration = Math.round((now - this.startedAt) / 1000);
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

  private pick<T>(items: readonly T[]): T {
    return pick(this.current.random, items);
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
