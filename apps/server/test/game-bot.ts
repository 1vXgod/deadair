/** A player over a real WebSocket: walks at legal speed, uses things by asking the server. */
import {
  GAME_EVENTS,
  GAME_MESSAGES,
  GAME_PHASES,
  NETWORK_TICK_HZ,
  PLAYER_CENTER_Y,
  freshStamina,
  maySprint,
  restStamina,
  spendStamina,
  SPRINT_SPEED,
  STAMINA,
  dequantizePosition,
  floorHeight,
  walkSpeed,
  type DoorId,
  type InteractableId,
  type Notice,
  type Point3,
  type SwitchColor,
} from '@deadair/shared';
import type { TestContext } from './helpers.js';
import {
  createRoom,
  joinRoom,
  q,
  sleep,
  verifiedAccount,
  waitFor,
  type Joined,
} from './rooms-helpers.js';

export interface GameFields {
  phase: number;
  timeLeft: number;
  water: number;
  fuse: number;
  fuseHolder: string;
  fuseX: number;
  fuseY: number;
  fuseZ: number;
  documentSpot: number;
  generator: number;
  pump: number;
  exit: number;
  doorPump: number;
  doorGenerator: number;
  doorControl: number;
  round: number;
  radioSpeaker: string;
  stations: { spot: number; user: string; device: number }[];
}

export class Bot {
  position: Point3 = { x: 0, y: 0, z: 0 };
  readonly notices: Notice[] = [];
  sequence: SwitchColor[] | null = null;
  readonly stamina = freshStamina();

  constructor(readonly joined: Joined) {
    joined.room.onMessage(GAME_EVENTS.notice, (m: { notice: Notice }) => {
      this.notices.push(m.notice);
    });
    joined.room.onMessage(GAME_EVENTS.document, (m: { sequence: SwitchColor[] }) => {
      this.sequence = m.sequence;
    });
    joined.room.onMessage(GAME_EVENTS.announce, () => {});
    joined.room.onMessage(GAME_EVENTS.effect, () => {});
    this.resync();
  }
  get id() {
    return this.joined.room.sessionId;
  }
  get game(): GameFields {
    return (this.joined.room.state as unknown as { game: GameFields }).game;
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
    this.joined.room.send(type, payload);
  }
  /** Runs in a straight line as long as the stamina lasts, one update per network tick. */
  async walk(x: number, z: number) {
    for (;;) {
      const running = maySprint(this.stamina, this.game.fuseHolder === this.id);
      if (running) spendStamina(this.stamina, 1 / NETWORK_TICK_HZ / STAMINA.sprintSeconds);
      else restStamina(this.stamina, 1 / NETWORK_TICK_HZ, false);
      const step = (running ? SPRINT_SPEED : walkSpeed(this.stamina)) / NETWORK_TICK_HZ;
      const dx = x - this.position.x;
      const dz = z - this.position.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.01) return;
      const k = Math.min(1, step / d);
      this.position.x += dx * k;
      this.position.z += dz * k;
      this.position.y = floorHeight(this.position.x, this.position.z) + PLAYER_CENTER_Y;
      this.send('move', {
        x: q(this.position.x),
        y: q(this.position.y),
        z: q(this.position.z),
        yaw: 0,
        state: running ? 'run' : 'walk',
      });
      await sleep(1000 / NETWORK_TICK_HZ);
    }
  }
  async path(...points: [number, number][]) {
    for (const [x, z] of points) await this.walk(x, z);
  }
  /** Opens a door unless it already is; waits out a lockdown. */
  async openDoor(id: DoorId) {
    const field = (
      { generator: 'doorGenerator', control: 'doorControl', pump: 'doorPump' } as const
    )[id];
    for (let i = 0; i < 80 && this.game[field] !== 1; i++) await this.use(`door.${id}`);
  }
  async use(target: InteractableId) {
    this.send(GAME_MESSAGES.interact, { target });
    await sleep(230);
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

export async function start(bots: Bot[]) {
  bots[0]!.send(GAME_MESSAGES.start);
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
