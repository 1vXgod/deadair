/** A round without a network: a clock of its own, and players who stand where they are put. */
import {
  DOCUMENT_SPOTS,
  GENERATOR_START_MS,
  INTERACT_POINTS,
  PRESSURE,
  spawnCenter,
  SWITCH_COLORS,
  WORKER_SPOTS,
  type Announcement,
  type DocumentPayload,
  type HoldId,
  type InteractableId,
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
import { BotCrew } from '../src/game/bots.js';
import { createPlan, type RoundPlan } from '../src/game/plan.js';
import { pairs } from '../src/game/puzzles/relays.js';
import { FacilityRound, type RoundPlayer } from '../src/game/round.js';

export interface SimOptions {
  seed?: number;
  /** Only rounds like this. */
  want?: (plan: RoundPlan) => boolean;
  minPlayers?: number;
}

export class Sim {
  readonly players: RoundPlayer[] = [];
  readonly lines: Announcement[] = [];
  readonly hints: (RoomId | undefined)[] = [];
  readonly effects: WorldEffect[] = [];
  readonly notices: [string, Notice][] = [];
  readonly documents: [string, DocumentPayload][] = [];
  readonly panels: [string, PanelId | null][] = [];
  readonly screens: [string, ScreenPayload | null][] = [];
  readonly gauge: [string, number][] = [];
  readonly speech: [string, Speech][] = [];
  readonly round: FacilityRound;
  /** Empty unless a test adds some. */
  readonly crew: BotCrew;
  now = 1_000_000;

  constructor(
    names: string[],
    { seed = 1, want = (p) => p.setup.start === 'sheet', minPlayers = 1 }: SimOptions = {},
  ) {
    for (const [i, id] of names.entries()) {
      this.players.push({
        id,
        userId: `user-${id}`,
        position: spawnCenter(i),
        connected: true,
      });
    }
    let next = seed * 1000;
    this.round = new FacilityRound({
      players: () => [...this.players, ...this.crew.players()],
      minPlayers,
      seed: () => {
        while (!want(createPlan(next))) next++;
        return next++;
      },
      events: {
        announce: (line, room) => {
          this.lines.push(line);
          if (line.startsWith('hint.')) this.hints.push(room);
        },
        effect: (effect) => this.effects.push(effect),
        notice: (id, notice) => this.notices.push([id, notice]),
        document: (id, document) => this.documents.push([id, document]),
        panel: (id, panel) => this.panels.push([id, panel]),
        screen: (id, screen) => this.screens.push([id, screen]),
        gauge: (id, value) => this.gauge.push([id, value]),
        speech: (id, speech) => this.speech.push([id, speech]),
      },
    });
    this.crew = new BotCrew(this.round);
  }

  get view() {
    return this.round.view;
  }
  get plan() {
    return this.round.plan;
  }
  player(id: string) {
    return this.players.find((p) => p.id === id)!;
  }
  advance(ms: number, step = 100) {
    for (let t = 0; t < ms; t += step) {
      this.now += step;
      this.crew.tick(this.now, step / 1000, this.players[0]);
      this.round.tick(this.now);
    }
  }
  where(target: InteractableId): Point3 {
    switch (target) {
      case 'fuse':
        return this.view.fusePosition;
      case 'document':
        return DOCUMENT_SPOTS[this.view.documentSpot]!;
      case 'worker':
        return WORKER_SPOTS[this.view.setup!.worker.spot]!;
      case 'medkit':
        return this.view.medkitPosition;
      default:
        return INTERACT_POINTS[target];
    }
  }
  /** Stands the player next to the target, on its floor. */
  stand(id: string, target: InteractableId) {
    const p = this.where(target);
    this.player(id).position = { x: p.x, y: p.y - 0.4, z: p.z };
  }
  /** Goes there and presses E. */
  use(id: string, target: InteractableId) {
    this.stand(id, target);
    this.now += 200;
    return this.round.interact(id, target, this.now);
  }
  hold(id: string, target: HoldId) {
    this.stand(id, target);
    this.round.hold(id, target);
  }
  ask(id: string, action: WorkerAction) {
    this.stand(id, 'worker');
    this.round.askWorker(id, action);
  }
  noticesOf(id: string) {
    return this.notices.filter(([who]) => who === id).map(([, n]) => n);
  }

  restorePower(id = 'a') {
    this.use(id, 'fuse');
    this.use(id, 'generator.fuse');
    if (this.plan.setup.start === 'sheet') {
      for (const c of this.plan.sequence) this.use(id, `generator.${c}`);
    } else {
      const { fuel, cooling, button } = this.plan.settings;
      while (this.view.fuel !== fuel) this.use(id, 'generator.fuel');
      if (this.view.cooling !== cooling) this.use(id, 'generator.cooling');
      this.use(id, `start.${button}`);
    }
    this.advance(GENERATOR_START_MS + 100);
  }
  wrongSequence(): SwitchColor[] {
    const right = this.plan.sequence;
    const last = SWITCH_COLORS.find((c) => c !== right.at(-1))!;
    return [...right.slice(0, -1), last];
  }

  /** Turns the wheel until the needle is there. */
  turnTo(id: string, value: number) {
    const { right } = this.plan.pressure;
    for (let i = 0; i < 200 && Math.abs(this.round.pumps.pressure - value) > 1; i++) {
      const up = value > this.round.pumps.pressure;
      this.hold(id, up === (right === 1) ? 'pump.right' : 'pump.left');
      this.advance(100);
    }
    this.round.hold(id, null);
  }
  /** Both hold for as long as it takes. */
  press(valve: string, panel: string) {
    this.hold(valve, 'pump.valve');
    this.hold(panel, 'pump.panel');
    this.advance(PRESSURE.holdSeconds * 1000 + 200);
  }
  restorePumps(valve = 'a', panel = 'b') {
    this.turnTo(valve, this.plan.pressure.low + PRESSURE.width / 2);
    this.press(valve, panel);
  }

  answer() {
    const { wall, rows } = this.view.setup!;
    return rows.map((row) => pairs(wall, row)[0]!);
  }
  resetRelays(id = 'a') {
    this.stand(id, 'relays');
    this.round.connectRelays(id, this.answer(), this.now);
  }
}
