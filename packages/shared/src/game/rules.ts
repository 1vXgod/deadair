/** Every tunable number of a round. The server applies them; the client only displays. */

export const ROUND_SECONDS_DEFAULT = 360;
export const ROUND_SECONDS_MIN = 120;
export const ROUND_SECONDS_MAX = 900;
/** What the host can pick in the lobby. */
export const ROUND_SECONDS_CHOICES = [300, 360, 480, 600] as const;

/** How far (metres, from the eyes) a player can use something. */
export const INTERACT_RANGE = 2.4;
/** Extra reach the server tolerates for latency and interpolation. */
export const INTERACT_SLACK = 0.9;
/** Repeated presses faster than this are ignored (double-clicks, key repeat). */
export const INTERACT_COOLDOWN_MS = 180;
/** Eyes above the capsule centre. */
export const EYE_OFFSET = 0.72;

/** Presses in the generator start-up sequence. */
export const SEQUENCE_LENGTH = 4;
/** Lockout after a wrong sequence. */
export const GENERATOR_TRIP_MS = 6_000;
/** Spin-up between the right sequence and power. */
export const GENERATOR_START_MS = 3_500;

/** Valve and panel must both be engaged within this window, by two different players. */
export const PUMP_WINDOW_MS = 3_000;
/** With a single player connected the window is longer and one person may do both. */
export const PUMP_SOLO_WINDOW_MS = 9_000;

/** Fraction of the facility already under water when the round starts. */
export const WATER_START = 0.1;
/** Untouched, the facility floods completely in this multiple of the round length. */
export const FLOOD_TIME_FACTOR = 1.2;
/** A tripped generator surges the flood by this much. */
export const TRIP_FLOOD_SURGE = 0.05;
/** Seconds the pumps need to empty a completely flooded facility. */
export const DRAIN_SECONDS = 45;
/** Surface height at water level 0 (below the pump-room floor) and 1 (over the hall floor). */
export const WATER_MIN_Y = -1.95;
export const WATER_MAX_Y = 0.42;

export function waterHeight(level: number): number {
  return WATER_MIN_Y + (WATER_MAX_Y - WATER_MIN_Y) * Math.min(1, Math.max(0, level));
}

/** An opened door closes by itself after this long, once nobody stands near it. */
export const DOOR_AUTO_CLOSE_MS = 9_000;
export const DOOR_CLEAR_DISTANCE = 2.2;
/** How long a lockdown keeps a door shut. */
export const DOOR_LOCKDOWN_MS = 11_000;

/** Random facility failures: the gap between two of them. */
export const INCIDENT_MIN_MS = 32_000;
export const INCIDENT_MAX_MS = 55_000;

/** Everyone out wins at once; when time runs out, this share of the team must be out. */
export const EVAC_REQUIRED_SHARE = 0.5;

/** Server simulation rate of the round. */
export const ROUND_TICK_MS = 100;
