/** A player over a real WebSocket: walks at legal speed, uses things by asking the server. */
import {
  DOOR_FIELDS,
  FALL,
  footing,
  GAME_EVENTS,
  GAME_MESSAGES,
  GAME_PHASES,
  GRAVITY,
  LADDER_SPEED,
  LADDER_WELL,
  NETWORK_TICK_HZ,
  PLAYER_CENTER_Y,
  freshStamina,
  maySprint,
  quantizeYaw,
  restStamina,
  spendStamina,
  SPRINT_SPEED,
  STAMINA,
  dequantizePosition,
  floorHeight,
  walkSpeed,
  type Announcement,
  type DocumentPayload,
  type DoorId,
  type HoldId,
  type InteractableId,
  type MovementState,
  type Notice,
  type PanelId,
  type Point3,
  type RoundSetup,
  type ScreenPayload,
  type Speech,
} from '@deadair/shared';
import { createTrack, type MovementTrack } from '../src/realtime/movement.js';
import type { TestContext } from './helpers.js';
import {
  createRoom,
  joinRoom,
  q,
  serverRoom,
  sleep,
  verifiedAccount,
  waitFor,
  type Joined,
} from './rooms-helpers.js';

export interface GameFields extends Record<(typeof DOOR_FIELDS)[DoorId], number> {
  phase: number;
  practice: boolean;
  minPlayers: number;
  setup: string;
  timeLeft: number;
  water: number;
  fuse: number;
  fuseHolder: string;
  fuseX: number;
  fuseY: number;
  fuseZ: number;
  documentSpot: number;
  generator: number;
  fuel: number;
  cooling: boolean;
  pump: number;
  valveEngaged: boolean;
  panelEngaged: boolean;
  relays: boolean;
  computer: number;
  exit: number;
  round: number;
  radioSpeaker: string;
  stations: { spot: number; user: string; device: number }[];
}

const TICK = 1 / NETWORK_TICK_HZ;

export class Bot {
  position: Point3 = { x: 0, y: 0, z: 0 };
  readonly notices: Notice[] = [];
  readonly lines: Announcement[] = [];
  document: DocumentPayload | null = null;
  panel: PanelId | null = null;
  screen: ScreenPayload | null = null;
  gauge: number | null = null;
  readonly speech: Speech[] = [];
  readonly stamina = freshStamina();
  /** Delay of the next message in milliseconds, to play a bad connection. The order stays. */
  lag: (() => number) | null = null;
  private readonly delayed: { at: number; type: string; payload: object }[] = [];
  private limpsUntil = 0;

  constructor(readonly joined: Joined) {
    joined.room.onMessage(GAME_EVENTS.notice, (m: { notice: Notice }) => {
      this.notices.push(m.notice);
    });
    joined.room.onMessage(GAME_EVENTS.document, (m: DocumentPayload) => {
      this.document = m;
    });
    joined.room.onMessage(GAME_EVENTS.announce, (m: { line: Announcement }) => {
      this.lines.push(m.line);
    });
    joined.room.onMessage(GAME_EVENTS.panel, (m: { panel: PanelId | null }) => {
      this.panel = m.panel;
    });
    joined.room.onMessage(GAME_EVENTS.screen, (m: { screen: ScreenPayload | null }) => {
      this.screen = m.screen;
    });
    joined.room.onMessage(GAME_EVENTS.gauge, (m: { value: number }) => {
      this.gauge = m.value;
    });
    joined.room.onMessage(GAME_EVENTS.speech, (m: Speech) => {
      this.speech.push(m);
    });
    joined.room.onMessage(GAME_EVENTS.effect, () => {});
    this.resync();
  }
  get id() {
    return this.joined.room.sessionId;
  }
  get game(): GameFields {
    return (this.joined.room.state as unknown as { game: GameFields }).game;
  }
  /** What everybody can see on the machines and walls. */
  get setup(): RoundSetup {
    return JSON.parse(this.game.setup) as RoundSetup;
  }
  resync() {
    const me = this.joined.room.state.players.get(this.id)!;
    this.position = {
      x: dequantizePosition(me.x),
      y: dequantizePosition(me.y),
      z: dequantizePosition(me.z),
    };
  }
  send(type: string, payload: object = {}) {
    if (!this.lag) {
      this.joined.room.send(type, payload);
      return;
    }
    const now = performance.now();
    const at = Math.max(this.delayed.at(-1)?.at ?? 0, now + this.lag());
    this.delayed.push({ at, type, payload });
    setTimeout(() => {
      while (this.delayed[0] && this.delayed[0].at <= performance.now() + 1) {
        const message = this.delayed.shift()!;
        this.joined.room.send(message.type, message.payload);
      }
    }, at - now);
  }
  /** Everything it said has left. */
  async settled() {
    while (this.delayed.length > 0) await sleep(20);
  }
  private move(state: MovementState, facing = 0) {
    const { x, y, z } = this.position;
    this.send('move', { x: q(x), y: q(y), z: q(z), yaw: quantizeYaw(facing), state });
    return sleep(TICK * 1000);
  }
  /**
   * Runs in a straight line as long as the stamina lasts, one update per network tick, over ramps
   * and stairs too.
   */
  async walk(x: number, z: number) {
    const p = this.position;
    for (;;) {
      const [dx, dz] = [x - p.x, z - p.z];
      const d = Math.hypot(dx, dz);
      if (d < 0.01) return;
      const heavy = this.game.fuseHolder === this.id;
      const ground = footing(p.x, p.z, p.y - PLAYER_CENTER_Y, dx, dz, heavy);
      const limping = performance.now() < this.limpsUntil;
      const running = maySprint(this.stamina, heavy) && !limping;
      if (running) spendStamina(this.stamina, (TICK * ground.stamina) / STAMINA.sprintSeconds);
      else restStamina(this.stamina, TICK, false);
      const pace = running ? SPRINT_SPEED : walkSpeed(this.stamina);
      const k = Math.min(1, (pace * ground.speed * (limping ? FALL.limpFactor : 1) * TICK) / d);
      p.x += dx * k;
      p.z += dz * k;
      p.y = floorHeight(p.x, p.z, p.y - PLAYER_CENTER_Y) + PLAYER_CENTER_Y;
      await this.move(running ? 'run' : 'walk', Math.atan2(dx, dz));
    }
  }
  /** Takes hold of the ladder in the shaft and climbs up or down until its feet are this high. */
  async climb(feet: number) {
    const goal = feet + PLAYER_CENTER_Y;
    this.position.z = LADDER_WELL.minZ + 0.3;
    while (Math.abs(goal - this.position.y) > 0.001) {
      const left = goal - this.position.y;
      this.position.y += Math.sign(left) * Math.min(Math.abs(left), LADDER_SPEED * TICK);
      await this.move('climb', Math.PI);
    }
  }
  /** Steps over an edge towards (x, z) and falls until its feet are this high. */
  async fall(x: number, z: number, feet: number) {
    const p = this.position;
    const from = p.y;
    const goal = feet + PLAYER_CENTER_Y;
    for (let speed = 0; p.y > goal;) {
      const d = Math.hypot(x - p.x, z - p.z);
      const k = d > 0 ? Math.min(1, (walkSpeed(this.stamina) * TICK) / d) : 0;
      p.x += (x - p.x) * k;
      p.z += (z - p.z) * k;
      speed += GRAVITY * TICK;
      p.y = Math.max(goal, p.y - speed * TICK);
      if (p.y > goal) await this.move('fall');
    }
    if (from - goal >= FALL.hurtMetres) {
      this.limpsUntil = performance.now() + FALL.limpSeconds * 1000;
    }
    await this.move('idle');
  }
  async path(...points: [number, number][]) {
    for (const [x, z] of points) await this.walk(x, z);
  }
  /** Opens a door unless it already is; waits out a lockdown. */
  async openDoor(id: DoorId) {
    const field = DOOR_FIELDS[id];
    for (let i = 0; i < 80 && this.game[field] !== 1; i++) await this.use(`door.${id}`);
  }
  async use(target: InteractableId) {
    this.send(GAME_MESSAGES.interact, { target });
    await sleep(230);
  }
  hold(target: HoldId | null) {
    this.send(GAME_MESSAGES.hold, { target });
  }
}

const connected: Joined[] = [];

/** Disconnects every bot. Call before closing the server, which waits for its clients. */
export async function leaveAll() {
  const open = connected.splice(0).filter((j) => j.room.connection.isOpen);
  await Promise.allSettled(open.map((j) => j.room.leave()));
}

export async function team(ctx: TestContext, endpoint: string, size: number) {
  const host = await verifiedAccount(ctx, 'host');
  const room = await createRoom(ctx, host, { name: 'Round' });
  const bots: Bot[] = [];
  for (let i = 0; i < size; i++) {
    const account = i === 0 ? host : await verifiedAccount(ctx);
    const joined = await joinRoom(ctx, endpoint, account, room.code);
    connected.push(joined);
    bots.push(new Bot(joined));
  }
  return { room, bots };
}

/** Puts a player somewhere without the way there (feet on `floor`). */
export function place(roomId: string, bot: Bot, x: number, floor: number, z: number) {
  const server = serverRoom(roomId);
  const { members } = server as unknown as { members: Map<string, { track: MovementTrack }> };
  const position = { x, y: floor + PLAYER_CENTER_Y, z };
  members.get(bot.id)!.track = createTrack(position, Date.now());
  const player = server.state.players.get(bot.id)!;
  [player.x, player.y, player.z] = [q(x), q(position.y), q(z)];
  bot.position = { ...position };
}

export async function start(bots: Bot[], practice = false) {
  bots[0]!.send(GAME_MESSAGES.start, practice ? { practice } : {});
  await waitFor(() => bots.every((b) => b.game.phase === GAME_PHASES.indexOf('playing')));
  for (const b of bots) b.resync();
}

/** Waypoints from the hall spawn area to a room, opening its door on the way. */
export async function goTo(bot: Bot, room: 'generator' | 'control' | 'pump') {
  if (room === 'generator') {
    await bot.path([4, 7], [9, 0], [17.6, 0]);
    await bot.openDoor('generator');
    await bot.path([21, 0]);
  } else if (room === 'control') {
    await bot.path([-9, 0], [-17.6, 0]);
    await bot.openDoor('control');
    await bot.path([-21, 0]);
  } else {
    await bot.path([0, 9], [0, 20.6]);
    await bot.openDoor('pump');
    await bot.path([0, 24]);
  }
}
