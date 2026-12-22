import { Client, type Room } from '@colyseus/sdk';
import {
  COMPUTER_STATUSES,
  DEVICES,
  DOOR_FIELDS,
  DOOR_IDS,
  DOOR_STATUSES,
  documentPayloadSchema,
  EXIT_STATUSES,
  FUSE_STATUSES,
  GAME_EVENTS,
  GAME_MESSAGES,
  GAME_PHASES,
  GENERATOR_STATUSES,
  LOSS_REASONS,
  LOUDNESS_STEPS,
  MEDKIT_STATUSES,
  PUMP_STATUSES,
  dequantizePosition,
  dequantizeYaw,
  quantizePosition,
  quantizeYaw,
  ROOM_CLOSE_CODES,
  ROOM_EVENTS,
  ROOM_MESSAGES,
  WORKER_STATUSES,
  WORKER_TOPICS,
  type AnnouncePayload,
  type BotOrder,
  type ChatEntry,
  type ComputerAction,
  type Device,
  type DoorId,
  type GameView,
  type HoldId,
  type InteractableId,
  type Notice,
  type PanelId,
  type RoundSetup,
  type ScreenPayload,
  type Speech,
  type WorkerAction,
  type WorldEffect,
  type JoinRoomResponse,
  type MovementState,
  type RoomErrorCode,
  type RoomSummary,
} from '@deadair/shared';
import { create } from 'zustand';
import { api, isApiError, realtimeEndpoint, type ClientErrorCode } from '../../lib/api';
import { applyEffect, resetGameStore, showMessage, useGameStore, worldFx } from '../game-store';
import { SnapshotBuffer, type Pose } from './interpolation';
import { liveBodies } from './live-poses';
import { parseNetSim, SlowLine } from './netsim';
import { setMyStamina } from '../stamina';
import { FULL_RADIO, setRadio } from './radio-store';
import { resetTorch, torchFromServer } from './torch-store';

/** Colyseus close code when automatic reconnection gave up. */
const FAILED_TO_RECONNECT = 4003;
const RECONNECT_KEY = 'deadair.reconnect';
const CHAT_KEEP = 100;

export interface PlayerView {
  sessionId: string;
  userId: string;
  displayName: string;
  ready: boolean;
  isHost: boolean;
  muted: boolean;
  speaking: boolean;
  connected: boolean;
  flashlight: boolean;
  /** Standing in the evacuation lift. */
  escaped: boolean;
}

export type NetStatus =
  | 'idle'
  | 'joining'
  | 'connected'
  | 'reconnecting'
  | 'reconnected'
  | 'failed'
  | 'kicked'
  | 'replaced'
  | 'closed'
  | 'error';

interface RoomStoreState {
  status: NetStatus;
  error: ClientErrorCode | null;
  retryAfterSeconds: number | undefined;
  needsPassword: boolean;
  room: RoomSummary | null;
  sessionId: string | null;
  players: PlayerView[];
  chat: ChatEntry[];
  chatError: RoomErrorCode | null;
}

const initialState: RoomStoreState = {
  status: 'idle',
  error: null,
  retryAfterSeconds: undefined,
  needsPassword: false,
  room: null,
  sessionId: null,
  players: [],
  chat: [],
  chatError: null,
};

export const useRoomStore = create<RoomStoreState>(() => ({ ...initialState }));

/** Synced fields of one player, as decoded from the room state. */
interface PlayerSchema extends Omit<PlayerView, 'sessionId'> {
  x: number;
  y: number;
  z: number;
  yaw: number;
  state: number;
  /** 0…LOUDNESS_STEPS. */
  loudness: number;
  /** Percent. */
  battery: number;
  radioOn: boolean;
  /** Percent. */
  lightBattery: number;
  /** Percent. */
  stamina: number;
  exhausted: boolean;
}
/** Mirror of the server's GameState: enumerations as indexes, positions in centimetres. */
interface GameSchema extends Record<(typeof DOOR_FIELDS)[DoorId], number> {
  phase: number;
  practice: boolean;
  minPlayers: number;
  botsAllowed: boolean;
  /** JSON of the RoundSetup, or ''. */
  setup: string;
  round: number;
  roundSeconds: number;
  timeLeft: number;
  water: number;
  fuse: number;
  fuseHolder: string;
  fuseX: number;
  fuseY: number;
  fuseZ: number;
  documentSpot: number;
  generator: number;
  generatorProgress: number;
  fuel: number;
  cooling: boolean;
  powerCut: boolean;
  pump: number;
  valveEngaged: boolean;
  panelEngaged: boolean;
  /** Percent. */
  pumpProgress: number;
  solo: boolean;
  relays: boolean;
  relaysLocked: boolean;
  computer: number;
  worker: number;
  /** Percent. */
  workerLife: number;
  workerAsked: boolean;
  workerShaft: boolean;
  /** Index plus one; 0 is none. */
  workerTopic: number;
  medkit: number;
  medkitHolder: string;
  medkitX: number;
  medkitY: number;
  medkitZ: number;
  exit: number;
  radioSpeaker: string;
  stations: Iterable<{ spot: number; user: string; device: number }>;
  lossReason: number;
  duration: number;
}
interface WorldSchema {
  game: GameSchema;
  players: Map<string, PlayerSchema> & {
    forEach(cb: (p: PlayerSchema, key: string) => void): void;
  };
}

export interface LocalPose {
  /** Capsule centre, metres. */
  x: number;
  y: number;
  z: number;
  /** Facing (radians). */
  yaw: number;
  state: MovementState;
  /** Ran out of stamina. */
  exhausted: boolean;
}

interface Correction {
  x: number;
  y: number;
  z: number;
  reason: string;
}

interface StoredSeat {
  code: string;
  token: string;
}

function readStoredSeat(): StoredSeat | null {
  try {
    const raw = sessionStorage.getItem(RECONNECT_KEY);
    return raw ? (JSON.parse(raw) as StoredSeat) : null;
  } catch {
    return null;
  }
}

function storeSeat(seat: StoredSeat | null) {
  try {
    if (seat) sessionStorage.setItem(RECONNECT_KEY, JSON.stringify(seat));
    else sessionStorage.removeItem(RECONNECT_KEY);
  } catch {
    // sessionStorage unavailable: reload-restore simply won't work.
  }
}

/**
 * The one live room connection. Joining always goes through the HTTP API (all server
 * checks), then the WebSocket consumes the seat. A page reload restores the seat with
 * the reconnection token kept in sessionStorage; network drops are handled by the SDK's
 * automatic reconnection, reported through the store's status.
 */
class RoomConnection {
  private client: Client | null = null;
  private room: Room<unknown, WorldSchema> | null = null;
  private code: string | null = null;
  private lastSent: string | null = null;
  private reconnectedTimer: ReturnType<typeof setTimeout> | undefined;
  private playersSignature = '';
  readonly buffers = new Map<string, SnapshotBuffer>();
  private readonly netsim = parseNetSim(
    typeof location === 'undefined' ? '' : location.search,
    import.meta.env.DEV,
  );
  private readonly upstream = new SlowLine(this.netsim);
  private readonly downstream = new SlowLine(this.netsim);
  /** Server position the local player must move to (spawn, restore or correction). */
  pendingTeleport: { x: number; y: number; z: number } | null = null;
  private leftComputer = false;
  /** Moves the server refused (for the browser tests: a fair player has none). */
  readonly rejectedMoves: string[] = [];

  get sessionId(): string | null {
    return this.room?.sessionId ?? null;
  }

  async join(code: string, password?: string): Promise<void> {
    this.reset();
    this.code = code;
    useRoomStore.setState({ ...initialState, status: 'joining' });
    const stored = readStoredSeat();
    if (stored && stored.code === code && !password) {
      try {
        // Summary first: message handlers must be registered as soon as the seat is
        // restored, or the chat history the server sends right away would be lost.
        const summary = await api.getRoom(code);
        const room = await this.getClient().reconnect(stored.token);
        await this.attach(room as Room<unknown, WorldSchema>, summary);
        return;
      } catch {
        storeSeat(null); // the seat expired: join normally below
      }
    }
    try {
      await this.consume(await api.joinRoom(code, password));
    } catch (error) {
      this.fail(error);
    }
  }

  /** Quick play: the API already chose (or created) the room and reserved a seat. */
  async quickPlay(): Promise<string | null> {
    this.reset();
    useRoomStore.setState({ ...initialState, status: 'joining' });
    try {
      const joined = await api.quickPlay();
      this.code = joined.room.code;
      await this.consume(joined);
      return joined.room.code;
    } catch (error) {
      this.fail(error);
      return null;
    }
  }

  private exitTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Page-level entry point: joins `code` unless this connection is already for it.
   * Paired with `exit()`, whose short delay lets React StrictMode's unmount/remount
   * cycle keep the same connection instead of leaving and re-joining.
   */
  enter(code: string): void {
    const pending = this.exitTimer !== undefined;
    clearTimeout(this.exitTimer);
    this.exitTimer = undefined;
    const live = ['joining', 'connected', 'reconnecting', 'reconnected'].includes(
      useRoomStore.getState().status,
    );
    if (this.code === code && (pending || live)) return;
    void this.join(code);
  }

  exit(): void {
    clearTimeout(this.exitTimer);
    this.exitTimer = setTimeout(() => {
      this.exitTimer = undefined;
      void this.leave();
    }, 100);
  }

  /** The page crashed: stay in the room, so that reloading restores the seat. */
  keepSeat(): void {
    clearTimeout(this.exitTimer);
    this.exitTimer = undefined;
  }

  async leave(): Promise<void> {
    this.code = null;
    storeSeat(null);
    const room = this.room;
    this.reset();
    useRoomStore.setState({ ...initialState });
    if (room) await room.leave(true).catch(() => undefined);
  }

  sendMove(pose: LocalPose): void {
    const room = this.room;
    if (!room || useRoomStore.getState().status === 'reconnecting') return;
    const message = {
      x: quantizePosition(pose.x),
      y: quantizePosition(pose.y),
      z: quantizePosition(pose.z),
      yaw: quantizeYaw(pose.yaw),
      state: pose.state,
      ...(pose.exhausted ? { exhausted: true } : {}),
    };
    // Send only changes: an idle player costs no bandwidth.
    const key = `${message.x},${message.y},${message.z},${message.yaw},${message.state},${pose.exhausted}`;
    if (key === this.lastSent) return;
    this.lastSent = key;
    this.upstream.send(() => room.send(ROOM_MESSAGES.move, message));
  }

  sendChat(text: string) {
    useRoomStore.setState({ chatError: null });
    this.room?.send(ROOM_MESSAGES.chat, { text });
  }
  setReady(ready: boolean) {
    this.room?.send(ROOM_MESSAGES.ready, { ready });
  }
  /** How loud we are talking, 0…LOUDNESS_STEPS. Never any audio. */
  sendVoiceLevel(level: number) {
    this.room?.send(ROOM_MESSAGES.voice, { level });
  }
  kick(sessionId: string) {
    this.room?.send(ROOM_MESSAGES.kick, { sessionId });
  }
  mute(sessionId: string, muted: boolean) {
    this.room?.send(ROOM_MESSAGES.mute, { sessionId, muted });
  }
  transferHost(sessionId: string) {
    this.room?.send(ROOM_MESSAGES.transferHost, { sessionId });
  }
  startRound(practice = false) {
    useRoomStore.setState({ chatError: null });
    this.room?.send(GAME_MESSAGES.start, practice ? { practice } : {});
  }
  returnToLobby() {
    this.room?.send(GAME_MESSAGES.toLobby, {});
  }
  setRoundSeconds(roundSeconds: number) {
    this.room?.send(GAME_MESSAGES.roundSettings, { roundSeconds });
  }
  /** Asks to use something; the server decides and the state shows the result. */
  interact(target: InteractableId) {
    if (target === 'computer') this.leftComputer = false;
    this.room?.send(GAME_MESSAGES.interact, { target });
  }
  /** E is down on this control, or up again (null). */
  hold(target: HoldId | null) {
    this.room?.send(GAME_MESSAGES.hold, { target });
  }
  /** Puts down the fuse, or else the medkit. */
  drop() {
    this.room?.send(GAME_MESSAGES.drop, {});
  }
  /** One cable per row of the relay board. */
  connectRelays(picks: [number, number][]) {
    this.room?.send(GAME_MESSAGES.relays, { picks });
  }
  enterCode(code: string) {
    this.room?.send(GAME_MESSAGES.keypad, { code });
  }
  useComputer(action: ComputerAction) {
    this.room?.send(GAME_MESSAGES.computer, action);
    if (action.action !== 'leave') return;
    // Whatever is still on its way must not open it again.
    this.leftComputer = true;
    useGameStore.setState({ screen: null });
  }
  askWorker(action: WorkerAction) {
    this.room?.send(GAME_MESSAGES.worker, { action });
  }
  /** Development only. */
  orderBots(order: BotOrder) {
    this.room?.send(GAME_MESSAGES.bot, { order });
  }
  setFlashlight(on: boolean) {
    this.room?.send(GAME_MESSAGES.flashlight, { on });
  }
  /** At a charging station: this device, not the other one. */
  charge(device: Device) {
    this.room?.send(GAME_MESSAGES.charge, { device });
  }
  /** The radio's talk key: asks for the channel, or gives it back. */
  setRadioKey(on: boolean) {
    this.room?.send(GAME_MESSAGES.radio, { on });
  }
  updateRoomSummary(room: RoomSummary) {
    useRoomStore.setState({ room });
  }

  // -------------------------------------------------------------------------

  private getClient(): Client {
    this.client ??= new Client(realtimeEndpoint());
    return this.client;
  }

  private async consume(joined: JoinRoomResponse) {
    const room = await this.getClient().consumeSeatReservation(joined.reservation as never);
    await this.attach(room as Room<unknown, WorldSchema>, joined.room);
  }

  private async attach(room: Room<unknown, WorldSchema>, summary: RoomSummary) {
    this.room = room;
    // Keep retrying for the whole 60 s window the server holds the seat.
    room.reconnection.maxRetries = 20;
    room.reconnection.minUptime = 1000;
    storeSeat({ code: summary.code, token: room.reconnectionToken });

    room.onMessage(ROOM_EVENTS.chatHistory, (entries: ChatEntry[]) =>
      useRoomStore.setState({ chat: entries.slice(-CHAT_KEEP) }),
    );
    room.onMessage(ROOM_EVENTS.chat, (entry: ChatEntry) =>
      useRoomStore.setState((s) => ({ chat: [...s.chat, entry].slice(-CHAT_KEEP) })),
    );
    room.onMessage(ROOM_EVENTS.error, ({ code }: { code: RoomErrorCode }) =>
      useRoomStore.setState({ chatError: code }),
    );
    room.onMessage(ROOM_EVENTS.correction, (c: Correction) => {
      // A new round, or back in the lobby: rested. Anything else is a rejected move.
      if (c.reason === 'round_start' || c.reason === 'lobby') setMyStamina();
      else if (import.meta.env.DEV) this.rejectedMoves.push(c.reason);
      this.pendingTeleport = {
        x: dequantizePosition(c.x),
        y: dequantizePosition(c.y),
        z: dequantizePosition(c.z),
      };
      this.lastSent = null;
    });
    room.onMessage(ROOM_EVENTS.settings, (settings: { name: string; capacity: number }) =>
      useRoomStore.setState((s) => (s.room ? { room: { ...s.room, ...settings } } : {})),
    );
    room.onMessage(GAME_EVENTS.notice, ({ notice }: { notice: Notice }) =>
      showMessage('notice', { notice }),
    );
    room.onMessage(GAME_EVENTS.announce, (said: AnnouncePayload) =>
      showMessage('announcement', said),
    );
    room.onMessage(GAME_EVENTS.speech, (speech: Speech) => showMessage('speech', speech));
    room.onMessage(GAME_EVENTS.document, (payload: unknown) => {
      const parsed = documentPayloadSchema.safeParse(payload);
      if (parsed.success) useGameStore.setState({ document: parsed.data });
    });
    room.onMessage(GAME_EVENTS.panel, ({ panel }: { panel: PanelId | null }) =>
      useGameStore.setState({ panel }),
    );
    room.onMessage(GAME_EVENTS.screen, ({ screen }: { screen: ScreenPayload | null }) => {
      if (!screen) this.leftComputer = false;
      else if (this.leftComputer) return;
      useGameStore.setState({ screen });
    });
    room.onMessage(GAME_EVENTS.gauge, ({ value }: { value: number }) => {
      worldFx.gauge = value;
    });
    room.onMessage(GAME_EVENTS.effect, (effect: WorldEffect) => applyEffect(effect));
    room.onStateChange((state) => this.onState(state));
    room.onDrop(() => {
      clearTimeout(this.reconnectedTimer);
      useRoomStore.setState({ status: 'reconnecting' });
    });
    room.onReconnect(() => {
      storeSeat({ code: summary.code, token: room.reconnectionToken });
      this.lastSent = null;
      useRoomStore.setState({ status: 'reconnected' });
      this.reconnectedTimer = setTimeout(() => {
        if (useRoomStore.getState().status === 'reconnected') {
          useRoomStore.setState({ status: 'connected' });
        }
      }, 2500);
    });
    room.onLeave((code: number) => {
      if (this.room !== room) return; // already replaced by a newer connection
      const status: NetStatus =
        code === ROOM_CLOSE_CODES.kicked
          ? 'kicked'
          : code === ROOM_CLOSE_CODES.replaced
            ? 'replaced'
            : code === ROOM_CLOSE_CODES.roomClosed
              ? 'closed'
              : code === FAILED_TO_RECONNECT || code === 1006
                ? 'failed'
                : 'idle';
      storeSeat(null);
      this.room = null;
      useRoomStore.setState({ status });
    });

    // The first full state arrives right after the join; wait for it if needed.
    if (!(room.state as WorldSchema | undefined)?.players) {
      await new Promise<void>((resolve) => room.onStateChange.once(() => resolve()));
    }
    const me = room.state.players.get(room.sessionId);
    if (me) {
      // Start where the server has us (spawn point, or the restored position).
      this.pendingTeleport = {
        x: dequantizePosition(me.x),
        y: dequantizePosition(me.y),
        z: dequantizePosition(me.z),
      };
      setMyStamina(me.stamina / 100, me.exhausted);
    }
    useRoomStore.setState({ status: 'connected', room: summary, sessionId: room.sessionId });
    this.onState(room.state);
  }

  private gameSignature = '';
  /** The setup only changes between rounds; it stays the same object until then. */
  private setup: { text: string; value: RoundSetup | null } = { text: '', value: null };

  /** Decodes the round into the game store, only when something in it changed. */
  private syncGame(g: GameSchema | undefined) {
    if (!g) return;
    const signature = JSON.stringify(g);
    if (signature === this.gameSignature) return;
    this.gameSignature = signature;
    const at = <T>(list: readonly T[], index: number): T => list[index] ?? list[0]!;
    const phase = at(GAME_PHASES, g.phase);
    const before = useGameStore.getState().view;
    // A new round puts everyone somewhere else: nobody walks there.
    if (phase !== before.phase) this.buffers.clear();
    if (g.round !== before.round) worldFx.gauge = null;
    if (g.setup !== this.setup.text) {
      this.setup = { text: g.setup, value: g.setup ? (JSON.parse(g.setup) as RoundSetup) : null };
    }
    useGameStore.setState({
      view: {
        phase,
        practice: g.practice,
        minPlayers: g.minPlayers,
        botsAllowed: g.botsAllowed,
        setup: this.setup.value,
        round: g.round,
        roundSeconds: g.roundSeconds,
        timeLeft: g.timeLeft,
        water: g.water / 1000,
        fuse: at(FUSE_STATUSES, g.fuse),
        fuseHolder: g.fuseHolder,
        fusePosition: {
          x: dequantizePosition(g.fuseX),
          y: dequantizePosition(g.fuseY),
          z: dequantizePosition(g.fuseZ),
        },
        documentSpot: g.documentSpot,
        generator: at(GENERATOR_STATUSES, g.generator),
        generatorProgress: g.generatorProgress,
        fuel: g.fuel,
        cooling: g.cooling,
        powerCut: g.powerCut,
        pump: at(PUMP_STATUSES, g.pump),
        valveEngaged: g.valveEngaged,
        panelEngaged: g.panelEngaged,
        pumpProgress: g.pumpProgress / 100,
        solo: g.solo,
        relays: g.relays,
        relaysLocked: g.relaysLocked,
        computer: at(COMPUTER_STATUSES, g.computer),
        worker: at(WORKER_STATUSES, g.worker),
        workerLife: g.workerLife / 100,
        workerAsked: g.workerAsked,
        workerShaft: g.workerShaft,
        workerTopic: WORKER_TOPICS[g.workerTopic - 1] ?? null,
        medkit: at(MEDKIT_STATUSES, g.medkit),
        medkitHolder: g.medkitHolder,
        medkitPosition: {
          x: dequantizePosition(g.medkitX),
          y: dequantizePosition(g.medkitY),
          z: dequantizePosition(g.medkitZ),
        },
        exit: at(EXIT_STATUSES, g.exit),
        doors: Object.fromEntries(
          DOOR_IDS.map((id) => [id, at(DOOR_STATUSES, g[DOOR_FIELDS[id]])]),
        ) as GameView['doors'],
        radioSpeaker: g.radioSpeaker,
        stations: [...g.stations].map(({ spot, user, device }) => ({
          spot,
          user,
          device: at(DEVICES, device),
        })),
        lossReason: at(LOSS_REASONS, g.lossReason),
        duration: g.duration,
      },
    });
  }

  private onState(state: WorldSchema) {
    const now = performance.now();
    this.syncGame(state.game);
    const views: PlayerView[] = [];
    const seen = new Set<string>();
    const poses: [SnapshotBuffer, Pose][] = [];
    state.players.forEach((p, sessionId) => {
      seen.add(sessionId);
      views.push({
        sessionId,
        userId: p.userId,
        displayName: p.displayName,
        ready: p.ready,
        isHost: p.isHost,
        muted: p.muted,
        speaking: p.speaking,
        connected: p.connected,
        flashlight: p.flashlight,
        escaped: p.escaped,
      });
      if (sessionId === this.room?.sessionId) {
        setRadio({ battery: p.battery, on: p.radioOn });
        torchFromServer({ battery: p.lightBattery, on: p.flashlight });
        return;
      }
      liveBodies.set(p.userId, {
        loudness: p.loudness / LOUDNESS_STEPS,
        battery: p.battery,
        lightBattery: p.lightBattery,
        stamina: p.stamina / 100,
        exhausted: p.exhausted,
      });
      let buffer = this.buffers.get(sessionId);
      if (!buffer) {
        buffer = new SnapshotBuffer();
        this.buffers.set(sessionId, buffer);
      }
      const pose = {
        x: dequantizePosition(p.x),
        y: dequantizePosition(p.y),
        z: dequantizePosition(p.z),
        yaw: dequantizeYaw(p.yaw),
        state: p.state,
      };
      poses.push([buffer, pose]);
    });
    this.downstream.send(() => {
      const at = this.netsim ? performance.now() : now;
      for (const [buffer, pose] of poses) buffer.push(at, pose);
    });
    for (const id of this.buffers.keys()) if (!seen.has(id)) this.buffers.delete(id);

    // Re-render the HUD only when something other than movement changed.
    const signature = JSON.stringify(views);
    if (signature !== this.playersSignature) {
      this.playersSignature = signature;
      useRoomStore.setState({ players: views });
    }
  }

  private fail(error: unknown) {
    const code: ClientErrorCode = isApiError(error) ? error.code : 'NETWORK_ERROR';
    useRoomStore.setState({
      status: 'error',
      error: code,
      retryAfterSeconds: isApiError(error) ? error.retryAfterSeconds : undefined,
      needsPassword: code === 'ROOM_PASSWORD_REQUIRED' || code === 'ROOM_PASSWORD_WRONG',
    });
  }

  private reset() {
    clearTimeout(this.reconnectedTimer);
    this.room = null;
    this.lastSent = null;
    this.playersSignature = '';
    this.gameSignature = '';
    this.leftComputer = false;
    resetGameStore();
    this.pendingTeleport = null;
    this.buffers.clear();
    liveBodies.clear();
    setRadio(FULL_RADIO);
    resetTorch();
  }
}

export const roomConnection = new RoomConnection();

/** Code of the room the browser was in before a reload, if any. */
export function storedRoomCode(): string | null {
  return readStoredSeat()?.code ?? null;
}

// Development builds expose read-only network state for the Playwright tests.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).__deadairNet = {
    rejectedMoves: () => roomConnection.rejectedMoves,
    bodies: () => [...liveBodies.values()],
    remotePositions: () =>
      [...roomConnection.buffers.values()].map((buffer) => {
        const pose = buffer.latest();
        return pose ? { x: pose.x, y: pose.y, z: pose.z } : null;
      }),
  };
}
