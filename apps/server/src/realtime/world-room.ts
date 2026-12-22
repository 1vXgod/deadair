import { Room, ServerError, type AuthContext, type Client, type Deferred } from '@colyseus/core';
import {
  botMessageSchema,
  chargeMessageSchema,
  chatMessageSchema,
  computerMessageSchema,
  dequantizePosition,
  dequantizeYaw,
  emptyMessageSchema,
  flashlightMessageSchema,
  GAME_EVENTS,
  GAME_MESSAGES,
  holdMessageSchema,
  interactMessageSchema,
  keypadMessageSchema,
  moveMessageSchema,
  MOVEMENT_STATES,
  muteMessageSchema,
  NETWORK_TICK_HZ,
  quantizePosition,
  quantizeYaw,
  readyMessageSchema,
  relaysMessageSchema,
  ROOM_CLOSE_CODES,
  ROOM_EVENTS,
  ROOM_MESSAGES,
  ROUND_TICK_MS,
  roundSettingsMessageSchema,
  LOBBY_POINTS,
  SPAWN_POINTS,
  spawnCenter,
  startMessageSchema,
  radioMessageSchema,
  voiceMessageSchema,
  targetMessageSchema,
  workerMessageSchema,
  type BotOrder,
  type ChatEntry,
  type RoomErrorCode,
  type SystemChatEvent,
} from '@deadair/shared';
import type { FastifyBaseLogger } from 'fastify';
import type { z } from 'zod';
import { BotCrew } from '../game/bots.js';
import { seedsFrom } from '../game/random.js';
import { syncGameState } from '../game/game-state.js';
import { facilityMoveError, FacilityRound, type RoundPlayer } from '../game/round.js';
import type { RoomService } from '../rooms/service.js';
import { VoiceGate } from '../voice/gate.js';
import type { VoiceAccess, VoiceService } from '../voice/livekit.js';
import { RingBuffer, SlidingWindowLimiter } from './chat.js';
import {
  apparentStamina,
  createTrack,
  OffenceCounter,
  passTime,
  validateMove,
  type MovementTrack,
} from './movement.js';
import { createWorldState, PlayerState, type WorldState } from './state.js';

/** What a joined client carries as `client.auth`. */
export interface WorldPlayerAuth {
  userId: string;
  username: string;
}

/** Validates the joining browser's session; throws a ServerError to reject. */
export type WorldAuthenticator = (context: AuthContext) => Promise<WorldPlayerAuth>;

export const WORLD_ROOM_NAME = 'world';

export interface WorldRoomTiming {
  reconnectSeconds: number;
  emptyDisposeMs: number;
  /** How often an occupied room refreshes rooms.last_active_at. */
  touchIntervalMs: number;
}

export interface WorldRoomDeps {
  authenticate: WorldAuthenticator;
  rooms: RoomService;
  voice: VoiceService | undefined;
  log: FastifyBaseLogger;
  timing: WorldRoomTiming;
  /** Presence channel carrying block/unblock events to every room. */
  blocksChannel: string;
  /** Players needed to start a round. */
  minPlayers: number;
  /** Every room starts with the round of this seed. Never on a public server. */
  roundSeed: number | null;
  /** Bots for testing alone. Never on a public server. */
  bots: boolean;
}

export interface WorldRoomCreateOptions {
  roomId: string;
  capacity: number;
}

export interface BlockEvent {
  blockerId: string;
  blockedId: string;
  blocked: boolean;
}

/** Returned by `hasUser` (used by the voice token endpoint, also across processes). */
export interface RoomMemberInfo {
  sessionId: string;
  voice: VoiceAccess;
  displayName: string;
}

interface Member {
  joinedAt: number;
  track: MovementTrack;
  offences: OffenceCounter;
  /** User ids this player has blocked. */
  blocks: Set<string>;
}

function setLoudness(player: PlayerState, level: number) {
  player.loudness = player.muted ? 0 : level;
  player.speaking = player.loudness > 0;
}

const STATE_INDEX = new Map(MOVEMENT_STATES.map((s, i) => [s, i]));

export function createWorldRoom(deps: WorldRoomDeps) {
  const { rooms, log, timing } = deps;

  return class WorldRoom extends Room<{ state: WorldState }> {
    // Colyseus defines state, maxClients, autoDispose, ... as accessors in its
    // constructor: they must be assigned (in onCreate), never declared as class fields,
    // which would shadow the accessors and silently disable serialization.

    private readonly members = new Map<string, Member>();
    private readonly reconnections = new Map<string, Deferred<Client>>();
    /** Sessions removed on purpose (kick / replaced): no reconnection, no "left" line. */
    private readonly removed = new Map<string, 'kicked' | 'replaced'>();
    private readonly chatLimiter = new SlidingWindowLimiter();
    private readonly history = new RingBuffer<ChatEntry>();
    private chatId = 0;
    private disposeTimer: { clear(): void } | undefined;
    private voiceGate: VoiceGate | undefined;
    /** The game itself. The room only carries requests in and state/events out. */
    readonly round: FacilityRound = new FacilityRound({
      minPlayers: deps.minPlayers,
      botsAllowed: deps.bots,
      ...(deps.roundSeed !== null && { seed: seedsFrom(deps.roundSeed) }),
      players: () => this.roundPlayers(),
      events: {
        announce: (line, room) =>
          this.broadcast(GAME_EVENTS.announce, room ? { line, room } : { line }),
        effect: (effect) => this.broadcast(GAME_EVENTS.effect, effect),
        notice: (id, notice) => this.clients.getById(id)?.send(GAME_EVENTS.notice, { notice }),
        document: (id, document) => this.clients.getById(id)?.send(GAME_EVENTS.document, document),
        panel: (id, panel) => this.clients.getById(id)?.send(GAME_EVENTS.panel, { panel }),
        screen: (id, screen) => this.clients.getById(id)?.send(GAME_EVENTS.screen, { screen }),
        gauge: (id, value) => this.clients.getById(id)?.send(GAME_EVENTS.gauge, { value }),
        speech: (id, speech) => this.clients.getById(id)?.send(GAME_EVENTS.speech, speech),
      },
    });
    private readonly crew = new BotCrew(this.round);
    private onBlockEvent = (event: BlockEvent) => this.applyBlock(event);

    static override async onAuth(_token: string, _options: unknown, context: AuthContext) {
      return deps.authenticate(context);
    }

    override async onCreate(options: WorldRoomCreateOptions) {
      this.roomId = options.roomId;
      this.state = createWorldState();
      this.autoDispose = false;
      this.maxMessagesPerSecond = 40;
      this.maxClients = options.capacity;
      this.patchRate = 1000 / NETWORK_TICK_HZ;
      if (deps.voice) {
        this.voiceGate = new VoiceGate(deps.voice, this.roomId, (error) =>
          log.error({ err: error, roomId: this.roomId }, 'room voice access failed'),
        );
      }

      this.handle(ROOM_MESSAGES.move, moveMessageSchema, (client, move) =>
        this.onMove(client, move),
      );
      this.handle(ROOM_MESSAGES.chat, chatMessageSchema, (client, { text }) =>
        this.onChat(client, text),
      );
      this.handle(ROOM_MESSAGES.ready, readyMessageSchema, (client, { ready }) => {
        const player = this.state.players.get(client.sessionId);
        if (player) player.ready = ready;
      });
      this.handle(ROOM_MESSAGES.voice, voiceMessageSchema, (client, { level }) => {
        const player = this.state.players.get(client.sessionId);
        if (player && this.mayTalk(client.sessionId)) setLoudness(player, level);
      });
      this.handle(ROOM_MESSAGES.kick, targetMessageSchema, (client, { sessionId }) =>
        this.hostAction(client, sessionId, () => this.kick(client, sessionId)),
      );
      this.handle(ROOM_MESSAGES.mute, muteMessageSchema, (client, { sessionId, muted }) =>
        this.hostAction(client, sessionId, () => this.setMuted(sessionId, muted)),
      );
      this.handle(ROOM_MESSAGES.transferHost, targetMessageSchema, (client, { sessionId }) =>
        this.hostAction(client, sessionId, () => this.makeHost(sessionId)),
      );

      this.handle(GAME_MESSAGES.start, startMessageSchema, (client, { practice }) =>
        this.hostOnly(client, () => this.startRound(client, practice === true)),
      );
      this.handle(GAME_MESSAGES.toLobby, emptyMessageSchema, (client) =>
        this.hostOnly(client, () => {
          const { phase, practice } = this.round.view;
          if ((phase !== 'playing' || practice) && this.round.toLobby()) {
            this.clearReady();
            this.gatherPlayers('lobby');
          }
          this.syncGame();
        }),
      );
      this.handle(GAME_MESSAGES.roundSettings, roundSettingsMessageSchema, (client, settings) =>
        this.hostOnly(client, () => {
          this.round.setRoundSeconds(settings.roundSeconds);
          this.syncGame();
        }),
      );
      this.handle(GAME_MESSAGES.interact, interactMessageSchema, (client, { target }) => {
        this.round.interact(client.sessionId, target, Date.now());
        this.syncGame();
      });
      this.handle(GAME_MESSAGES.drop, emptyMessageSchema, (client) => {
        if (this.round.view.phase === 'playing') this.round.drop(client.sessionId);
        this.syncGame();
      });
      this.handle(GAME_MESSAGES.radio, radioMessageSchema, (client, { on }) => {
        const player = this.roundPlayer(client.sessionId);
        if (!player) return;
        const { muted } = this.state.players.get(client.sessionId)!;
        if (on && !muted) this.round.radio.press(player);
        else this.round.radio.release(client.sessionId);
        this.syncGame();
      });
      this.handle(GAME_MESSAGES.flashlight, flashlightMessageSchema, (client, { on }) => {
        const player = this.roundPlayer(client.sessionId);
        if (player) this.round.flashlights.switch(player, on);
        this.syncGame();
      });
      this.handle(GAME_MESSAGES.charge, chargeMessageSchema, (client, { device }) => {
        const player = this.roundPlayer(client.sessionId);
        if (player) this.round.stations.choose(player, device);
        this.syncGame();
      });
      this.handle(GAME_MESSAGES.hold, holdMessageSchema, (client, { target }) => {
        this.round.hold(client.sessionId, target);
        this.syncGame();
      });
      this.handle(GAME_MESSAGES.relays, relaysMessageSchema, (client, { picks }) => {
        this.round.connectRelays(client.sessionId, picks, Date.now());
        this.syncGame();
      });
      this.handle(GAME_MESSAGES.keypad, keypadMessageSchema, (client, { code }) => {
        this.round.enterCode(client.sessionId, code, Date.now());
        this.syncGame();
      });
      this.handle(GAME_MESSAGES.computer, computerMessageSchema, (client, action) => {
        this.round.useComputer(client.sessionId, action, Date.now());
        this.syncGame();
      });
      this.handle(GAME_MESSAGES.worker, workerMessageSchema, (client, { action }) => {
        this.round.askWorker(client.sessionId, action);
        this.syncGame();
      });
      if (deps.bots) {
        this.handle(GAME_MESSAGES.bot, botMessageSchema, (client, { order }) =>
          this.hostOnly(client, () => this.orderBots(order)),
        );
        let last = Date.now();
        this.clock.setInterval(() => {
          const now = Date.now();
          this.moveBots(now, Math.min(0.2, (now - last) / 1000));
          last = now;
        }, 1000 / NETWORK_TICK_HZ);
      }
      this.syncGame();
      this.clock.setInterval(() => {
        if (this.round.view.phase === 'playing') this.tickRound();
        this.syncVoice();
      }, ROUND_TICK_MS);

      await this.presence.subscribe(deps.blocksChannel, this.onBlockEvent);
      this.clock.setInterval(() => {
        if (this.members.size > 0) void this.safely(rooms.touch(this.roomId), 'touch');
      }, timing.touchIntervalMs);
      this.scheduleDispose();
    }

    override async onJoin(client: Client) {
      const auth = client.auth as WorldPlayerAuth | undefined;
      if (!auth) throw new ServerError(401, 'UNAUTHENTICATED');

      const [displayName, blocks] = await Promise.all([
        rooms.displayName(auth.userId),
        rooms.blockedBy(auth.userId),
      ]);

      // One session per user: a new join (another tab, or a reload whose reconnection
      // token was lost) takes over the old seat, keeping host and ready state.
      let inherited: { isHost: boolean; ready: boolean } | undefined;
      for (const [sessionId, existing] of this.state.players) {
        if (existing.userId !== auth.userId) continue;
        inherited = { isHost: existing.isHost, ready: existing.ready };
        this.removeSession(sessionId, 'replaced');
      }

      const player = new PlayerState();
      player.userId = auth.userId;
      player.displayName = displayName;
      const spawn = this.freeSpawn();
      player.x = quantizePosition(spawn.x);
      player.y = quantizePosition(spawn.y);
      player.z = quantizePosition(spawn.z);
      player.yaw = 0;
      player.state = 0;
      player.ready = inherited?.ready ?? false;
      player.muted = false;
      player.speaking = false;
      player.loudness = 0;
      player.battery = 100;
      player.radioOn = true;
      player.stamina = 100;
      player.exhausted = false;
      player.connected = true;
      player.flashlight = false;
      player.lightBattery = 100;
      player.escaped = false;
      const hasHost = [...this.state.players.values()].some((p) => p.isHost);
      player.isHost = inherited?.isHost ?? !hasHost;
      this.state.players.set(client.sessionId, player);
      this.members.set(client.sessionId, {
        joinedAt: Date.now(),
        track: createTrack(spawn, Date.now()),
        offences: new OffenceCounter(),
        blocks: new Set(blocks),
      });
      this.syncGame();

      this.cancelDispose();
      if (player.isHost) void this.safely(rooms.setHost(this.roomId, auth.userId), 'setHost');
      void this.safely(rooms.recordJoin(this.roomId, auth.userId), 'recordJoin');
      client.send(
        ROOM_EVENTS.chatHistory,
        this.history.toArray().filter((e) => this.canSee(client.sessionId, e)),
      );
      if (!inherited) this.systemMessage('join', displayName);
    }

    override async onDrop(client: Client) {
      const player = this.state.players.get(client.sessionId);
      if (!player || this.removed.has(client.sessionId)) return;
      player.connected = false;
      setLoudness(player, 0);
      // The team must never wait a minute for a fuse that dropped off the network.
      this.round.release(client.sessionId);
      this.syncGame();
      const reconnection = this.allowReconnection(client, timing.reconnectSeconds);
      this.reconnections.set(client.sessionId, reconnection);
      try {
        await reconnection;
      } catch {
        // Window expired or cancelled; onLeave removes the player.
      } finally {
        this.reconnections.delete(client.sessionId);
      }
    }

    override onReconnect(client: Client) {
      const player = this.state.players.get(client.sessionId);
      if (player) player.connected = true;
      this.cancelDispose();
      // A reloaded page starts with an empty chat, and a dropped one missed messages.
      client.send(
        ROOM_EVENTS.chatHistory,
        this.history.toArray().filter((e) => this.canSee(client.sessionId, e)),
      );
    }

    override onLeave(client: Client) {
      const reason = this.removed.get(client.sessionId);
      this.removed.delete(client.sessionId);
      if (reason === 'replaced') return; // the new session already owns the seat
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      this.forget(client.sessionId);
      if (reason !== 'kicked') this.systemMessage('leave', player.displayName);
      void this.safely(rooms.recordLeave(this.roomId, player.userId), 'recordLeave');
      if (player.isHost) this.migrateHost();
      this.scheduleDispose();
    }

    override async onDispose() {
      await this.presence.unsubscribe(deps.blocksChannel, this.onBlockEvent);
      await this.safely(rooms.touch(this.roomId), 'touch');
    }

    // -----------------------------------------------------------------------
    // Called by the HTTP layer (possibly from another process via remoteRoomCall)
    // -----------------------------------------------------------------------

    hasUser(userId: string): RoomMemberInfo | null {
      for (const [sessionId, player] of this.state.players) {
        if (player.userId === userId && player.connected) {
          this.voiceGate?.expect(userId, Date.now());
          return { sessionId, voice: this.voiceAccess(player), displayName: player.displayName };
        }
      }
      return null;
    }

    async applySettings(settings: { name: string; capacity: number }) {
      this.maxClients = settings.capacity;
      if (this.clients.length < this.maxClients) await this.unlock();
      else await this.lock();
      this.broadcast(ROOM_EVENTS.settings, settings);
    }

    // -----------------------------------------------------------------------

    private handle<S extends z.ZodType>(
      type: string,
      schema: S,
      handler: (client: Client, payload: z.output<S>) => void | Promise<void>,
    ) {
      this.onMessage(type, (client: Client, payload: unknown) => {
        const parsed = schema.safeParse(payload);
        if (!parsed.success) {
          if (type !== ROOM_MESSAGES.move) this.sendError(client, 'invalid');
          return;
        }
        void Promise.resolve(handler(client, parsed.data)).catch((error: unknown) =>
          log.error({ err: error, roomId: this.roomId, type }, 'room message failed'),
        );
      });
    }

    private onMove(client: Client, move: z.output<typeof moveMessageSchema>) {
      const player = this.state.players.get(client.sessionId);
      const member = this.members.get(client.sessionId);
      if (!player || !member) return;
      const now = Date.now();
      const next = {
        x: dequantizePosition(move.x),
        y: dequantizePosition(move.y),
        z: dequantizePosition(move.z),
      };
      const heavy = this.round.carriesHeavy(client.sessionId);
      const result = validateMove(
        member.track,
        next,
        move.state,
        now,
        (from, to) => facilityMoveError(this.round, from, to, heavy),
        heavy,
      );
      if (!result.ok) {
        const p = member.track.position;
        client.send(ROOM_EVENTS.correction, {
          x: quantizePosition(p.x),
          y: quantizePosition(p.y),
          z: quantizePosition(p.z),
          reason: result.reason,
        });
        const count = member.offences.record(now);
        if (count !== null) {
          log.warn(
            {
              roomId: this.roomId,
              userId: player.userId,
              rejections: count,
              reason: result.reason,
            },
            'repeated invalid movement',
          );
        }
        return;
      }
      member.track.winded = move.exhausted === true;
      player.x = move.x;
      player.y = move.y;
      player.z = move.z;
      player.yaw = move.yaw;
      player.state = STATE_INDEX.get(move.state) ?? 0;
    }

    private onChat(client: Client, text: string) {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      // During a round there is only the radio.
      if (this.round.view.phase === 'playing') return this.sendError(client, 'invalid');
      if (player.muted) return this.sendError(client, 'chat_muted');
      if (!this.chatLimiter.tryConsume(client.sessionId, Date.now())) {
        return this.sendError(client, 'chat_rate_limited');
      }
      this.deliver({
        id: ++this.chatId,
        at: Date.now(),
        kind: 'user',
        sessionId: client.sessionId,
        userId: player.userId,
        name: player.displayName,
        text,
      });
    }

    private systemMessage(event: SystemChatEvent, name: string) {
      this.deliver({ id: ++this.chatId, at: Date.now(), kind: 'system', event, name });
    }

    /** Sends to everyone except players who blocked the author; keeps it for late joiners. */
    private deliver(entry: ChatEntry) {
      this.history.push(entry);
      for (const client of this.clients) {
        if (this.canSee(client.sessionId, entry)) client.send(ROOM_EVENTS.chat, entry);
      }
    }

    private canSee(sessionId: string, entry: ChatEntry): boolean {
      return entry.kind !== 'user' || !this.members.get(sessionId)?.blocks.has(entry.userId);
    }

    private applyBlock({ blockerId, blockedId, blocked }: BlockEvent) {
      for (const [sessionId, player] of this.state.players) {
        if (player.userId !== blockerId) continue;
        const blocks = this.members.get(sessionId)?.blocks;
        if (blocked) blocks?.add(blockedId);
        else blocks?.delete(blockedId);
      }
    }

    private hostOnly(client: Client, action: () => void) {
      const player = this.state.players.get(client.sessionId);
      if (!player?.isHost) return this.sendError(client, 'not_host');
      action();
    }

    private hostAction(
      client: Client,
      targetSessionId: string,
      action: () => void | Promise<void>,
    ) {
      const host = this.state.players.get(client.sessionId);
      if (!host?.isHost) return this.sendError(client, 'not_host');
      if (targetSessionId === client.sessionId || !this.state.players.has(targetSessionId)) {
        return this.sendError(client, 'invalid');
      }
      return action();
    }

    private async kick(host: Client, sessionId: string) {
      if (this.crew.has(sessionId)) return this.dismissBot(sessionId);
      const target = this.state.players.get(sessionId);
      const hostPlayer = this.state.players.get(host.sessionId);
      if (!target || !hostPlayer) return;
      await rooms.ban(this.roomId, target.userId, hostPlayer.userId);
      this.systemMessage('kick', target.displayName);
      this.removeSession(sessionId, 'kicked');
      void this.safely(rooms.recordLeave(this.roomId, target.userId), 'recordLeave');
      this.scheduleDispose();
    }

    private setMuted(sessionId: string, muted: boolean) {
      const target = this.state.players.get(sessionId);
      if (!target || !this.members.has(sessionId)) return;
      target.muted = muted;
      if (muted) {
        setLoudness(target, 0);
        this.round.radio.release(sessionId);
        this.syncGame();
      }
      this.syncVoice();
    }

    // -----------------------------------------------------------------------
    // Voice: free outside rounds, only the radio during one
    // -----------------------------------------------------------------------

    /** What LiveKit lets them do. An empty radio is deaf and mute whatever the client says. */
    private voiceAccess(player: PlayerState): VoiceAccess {
      const radio = this.round.view.phase !== 'playing' || player.radioOn;
      return { talk: radio && !player.muted, hear: radio };
    }

    private syncVoice() {
      const now = Date.now();
      for (const [sessionId, player] of this.state.players) {
        if (!this.members.has(sessionId)) continue;
        this.voiceGate?.set(player.userId, this.voiceAccess(player), now);
      }
    }

    /** During a round only whoever has the radio channel is talking, for the game. */
    private mayTalk(sessionId: string): boolean {
      const { phase, radioSpeaker } = this.round.view;
      return phase !== 'playing' || radioSpeaker === sessionId;
    }

    private makeHost(sessionId: string) {
      const target = this.state.players.get(sessionId);
      if (!target || !this.members.has(sessionId)) return;
      for (const player of this.state.players.values()) player.isHost = false;
      target.isHost = true;
      void this.safely(rooms.setHost(this.roomId, target.userId), 'setHost');
      this.systemMessage('host', target.displayName);
    }

    /** Host passes to the longest-present connected player (or anyone left). */
    private migrateHost() {
      const candidates = [...this.state.players.entries()]
        .filter(([id]) => this.members.has(id))
        .sort(
          ([a], [b]) => (this.members.get(a)?.joinedAt ?? 0) - (this.members.get(b)?.joinedAt ?? 0),
        );
      const next = candidates.find(([, p]) => p.connected) ?? candidates[0];
      if (next) this.makeHost(next[0]);
    }

    /**
     * Removes a session immediately: kicked or replaced. Connected clients are closed;
     * a pending reconnection is cancelled. The seat is freed here, so onLeave (which
     * follows) only cleans up.
     */
    private removeSession(sessionId: string, reason: 'kicked' | 'replaced') {
      const player = this.state.players.get(sessionId);
      const wasHost = player?.isHost ?? false;
      this.removed.set(sessionId, reason);
      this.forget(sessionId);
      const client = this.clients.getById(sessionId);
      if (client) {
        client.leave(reason === 'kicked' ? ROOM_CLOSE_CODES.kicked : ROOM_CLOSE_CODES.replaced);
      } else {
        this.reconnections.get(sessionId)?.reject(new Error(reason));
      }
      if (reason === 'kicked' && wasHost) this.migrateHost();
    }

    private forget(sessionId: string) {
      this.round.release(sessionId);
      const userId = this.state.players.get(sessionId)?.userId;
      if (userId) this.voiceGate?.forget(userId);
      this.state.players.delete(sessionId);
      this.members.delete(sessionId);
      this.chatLimiter.delete(sessionId);
      // An empty facility does not keep playing by itself.
      if (this.members.size === 0) {
        for (const { id } of [...this.crew.all]) this.dismissBot(id);
        this.round.toLobby();
      }
      this.syncGame();
    }

    // -----------------------------------------------------------------------
    // The round
    // -----------------------------------------------------------------------

    private roundPlayer(id: string): RoundPlayer | undefined {
      const player = this.state.players.get(id);
      const member = this.members.get(id);
      if (!player || !member) return undefined;
      const { userId, connected, yaw } = player;
      const { position } = member.track;
      return { id, userId, position, facing: dequantizeYaw(yaw), connected };
    }

    private *roundPlayers(): Iterable<RoundPlayer> {
      for (const id of this.members.keys()) {
        const player = this.roundPlayer(id);
        if (player) yield player;
      }
      yield* this.crew.players();
    }

    /** First spawn point nobody is standing on. */
    private freeSpawn() {
      const taken = [
        ...[...this.members.values()].map((m) => m.track.position),
        ...this.crew.all.map((bot) => bot.position),
      ];
      const points = this.round.view.phase === 'lobby' ? LOBBY_POINTS : SPAWN_POINTS;
      for (let i = 0; i < points.length; i++) {
        const spot = spawnCenter(i, points);
        if (taken.every((p) => Math.hypot(p.x - spot.x, p.z - spot.z) > 0.9)) return spot;
      }
      return spawnCenter(this.members.size, points);
    }

    /** Puts everyone on a spawn point of their own. */
    private gatherPlayers(reason: 'round_start' | 'lobby') {
      const now = Date.now();
      this.crew.gather(reason === 'lobby' ? 'lobby' : 'round', this.members.size);
      this.showBots();
      let index = 0;
      for (const [sessionId, member] of this.members) {
        const spawn = spawnCenter(index++, reason === 'lobby' ? LOBBY_POINTS : SPAWN_POINTS);
        member.track = createTrack(spawn, now);
        const player = this.state.players.get(sessionId);
        if (!player) continue;
        player.x = quantizePosition(spawn.x);
        player.y = quantizePosition(spawn.y);
        player.z = quantizePosition(spawn.z);
        player.escaped = false;
        this.clients.getById(sessionId)?.send(ROOM_EVENTS.correction, {
          x: player.x,
          y: player.y,
          z: player.z,
          reason,
        });
      }
    }

    // -----------------------------------------------------------------------
    // Bots (development only)
    // -----------------------------------------------------------------------

    private orderBots(order: BotOrder) {
      if (order === 'add') {
        if (this.round.view.phase === 'playing') return;
        const bot = this.crew.add(this.members.size);
        if (!bot) return;
        const player = new PlayerState();
        Object.assign(player, {
          ...{ userId: bot.id, displayName: bot.name, yaw: 0, state: 0, ready: true },
          ...{ isHost: false, muted: false, speaking: false, loudness: 0, connected: true },
          ...{ battery: 100, radioOn: true, stamina: 100, exhausted: false },
          ...{ flashlight: false, lightBattery: 100, escaped: false },
        });
        this.state.players.set(bot.id, player);
        this.showBots();
      } else if (order === 'remove') this.dismissBot();
      else this.crew.order(order);
      this.syncGame();
    }

    private dismissBot(id?: string) {
      const gone = this.crew.remove(id);
      if (gone) this.state.players.delete(gone);
    }

    private moveBots(now: number, elapsed: number) {
      if (this.crew.all.length === 0) return;
      const host = [...this.members.keys()].find((id) => this.state.players.get(id)?.isHost);
      this.crew.tick(now, elapsed, host === undefined ? undefined : this.roundPlayer(host));
      this.showBots();
    }

    private showBots() {
      for (const bot of this.crew.all) {
        const player = this.state.players.get(bot.id);
        if (!player) continue;
        player.x = quantizePosition(bot.position.x);
        player.y = quantizePosition(bot.position.y);
        player.z = quantizePosition(bot.position.z);
        player.yaw = quantizeYaw(bot.facing);
        player.state = STATE_INDEX.get(bot.state) ?? 0;
        player.escaped = this.round.view.phase !== 'lobby' && this.round.isOut(bot.position);
      }
    }

    private startRound(host: Client, practice: boolean) {
      const now = Date.now();
      const problem = this.round.start(now, { practice });
      if (problem === 'tooFew') return this.sendError(host, 'too_few_players');
      if (problem) return;
      const { seed, setup } = this.round.plan;
      // With the seed a round can be played again exactly as it was.
      log.info(
        { roomId: this.roomId, round: this.round.view.round, seed, start: setup.start, practice },
        'round started',
      );
      this.gatherPlayers('round_start');
      this.clearReady();
      this.syncGame();
      void this.safely(rooms.touch(this.roomId), 'touch');
    }

    private tickRound() {
      this.round.tick(Date.now());
      this.syncGame();
      // After the tick that ends the round too: the last one in is also out.
      for (const [sessionId, member] of this.members) {
        const player = this.state.players.get(sessionId);
        if (!player) continue;
        player.escaped = this.round.isOut(member.track.position);
        passTime(member.track, Date.now());
        const { level, exhausted } = apparentStamina(member.track);
        player.stamina = Math.floor(level * 20) * 5;
        player.exhausted = exhausted;
      }
    }

    private clearReady() {
      for (const [id, player] of this.state.players) player.ready = this.crew.has(id);
    }

    private syncGame() {
      syncGameState(this.state.game, this.round.view);
      const { radio, flashlights } = this.round;
      for (const [sessionId, player] of this.state.players) {
        player.battery = radio.batteries.percent(player);
        player.radioOn = radio.works(player);
        player.flashlight = flashlights.isOn({ id: sessionId });
        player.lightBattery = flashlights.batteries.percent(player);
        if (!this.mayTalk(sessionId)) setLoudness(player, 0);
      }
    }

    private scheduleDispose() {
      if (this.members.size > 0 || this.disposeTimer) return;
      this.disposeTimer = this.clock.setTimeout(() => {
        this.disposeTimer = undefined;
        if (this.members.size > 0) return;
        // A seat handed out but not yet taken, or a client still inside onJoin (it is
        // in `clients` before its player is in the state): wait. Unclaimed reservations
        // expire on their own, so this cannot loop forever.
        if (this.pendingSeats() > 0 || this.clients.length > 0) {
          this.scheduleDispose();
          return;
        }
        void this.disconnect(ROOM_CLOSE_CODES.roomClosed);
      }, timing.emptyDisposeMs);
    }

    private pendingSeats(): number {
      // Colyseus keeps outstanding reservations in a private map (no public count).
      const seats = (this as unknown as { _reservedSeats?: object })._reservedSeats;
      return seats ? Object.keys(seats).length : 0;
    }

    private cancelDispose() {
      this.disposeTimer?.clear();
      this.disposeTimer = undefined;
    }

    private sendError(client: Client, code: RoomErrorCode) {
      client.send(ROOM_EVENTS.error, { code });
    }

    private async safely(promise: Promise<unknown>, what: string) {
      try {
        await promise;
      } catch (error) {
        log.error({ err: error, roomId: this.roomId }, `room ${what} failed`);
      }
    }
  };
}

export type WorldRoomClass = ReturnType<typeof createWorldRoom>;
export type WorldRoomInstance = InstanceType<WorldRoomClass>;
