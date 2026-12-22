import { MapSchema, schema, t, type SchemaType } from '@colyseus/schema';
import { GameState } from '../game/game-state.js';

/**
 * Synced per-player state. Positions are int16 centimetres (capsule centre), yaw is a
 * uint16 fraction of a turn and the movement state is an index into MOVEMENT_STATES,
 * so a moving player costs a few bytes per patch and an idle one costs nothing.
 */
export const PlayerState = schema(
  {
    userId: t.string(),
    displayName: t.string(),
    x: t.int16(),
    y: t.int16(),
    z: t.int16(),
    yaw: t.uint16(),
    state: t.uint8(),
    ready: t.boolean(),
    isHost: t.boolean(),
    muted: t.boolean(),
    speaking: t.boolean(),
    /** How loud they talk, 0…15 (0 = silent). */
    loudness: t.uint8(),
    /** Walkie-talkie battery, percent. */
    battery: t.uint8(),
    /** False once it ran empty, until it has been charged again. */
    radioOn: t.boolean(),
    /** How much sprinting is left, percent in steps of 5. Others hear it as breathing. */
    stamina: t.uint8(),
    /** Ran empty: can't sprint until some of it is back. */
    exhausted: t.boolean(),
    /** False while the player is inside the reconnection window. */
    connected: t.boolean(),
    /** Theirs is on. */
    flashlight: t.boolean(),
    /** Its battery, percent. */
    lightBattery: t.uint8(),
    /** In the evacuation lift while it is open; frozen when the round ends. */
    escaped: t.boolean(),
  },
  'PlayerState',
);
export type PlayerState = SchemaType<typeof PlayerState>;

export const WorldState = schema(
  {
    /** Keyed by Colyseus session id (stable across a reconnection). */
    players: t.map(PlayerState),
    game: t.ref(GameState),
  },
  'WorldState',
);
export type WorldState = SchemaType<typeof WorldState>;

export function createWorldState(): WorldState {
  const state = new WorldState();
  state.players = new MapSchema<PlayerState>();
  state.game = new GameState();
  return state;
}
