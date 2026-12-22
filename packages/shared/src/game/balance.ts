/**
 * Every balance value of the game in one place: round, water, movement, radio, light, sound. The
 * server applies the rules; the client uses the same numbers to show and play them.
 */

/** A round needs this many players. Learning alone happens in practice mode. */
export const MIN_PLAYERS = 3;

export const ROUND_SECONDS_DEFAULT = 480;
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
/** Lockout after a wrong start. */
export const GENERATOR_TRIP_MS = 10_000;
/** Spin-up between the right sequence and power. */
export const GENERATOR_START_MS = 3_500;

/** Task 2, balancing the pressure. The gauge goes from 0 to 100. */
export const PRESSURE = {
  /** Width of the right range. */
  width: 6,
  /** The needle starts at least this far away from it. */
  startsOff: 20,
  /** Turning the wheel moves the needle this much per second. */
  perSecond: 10,
  /** Valve wheel and pump switch are held together for this long, by two different players. */
  holdSeconds: 5,
  /** Too high and a pipe bursts: the flood rises by this much. */
  burstSurge: 0.05,
  /** After a failed start the pumps need this long. */
  restSeconds: 3,
  /** Only one player left: a lever holds the wheel for this long. */
  leverSeconds: 35,
} as const;

/** Task 3, the relays. */
export const RELAYS = {
  /** Wrong: seconds off the clock... */
  penaltySeconds: 15,
  /** ...and the breaker is out for this long: a dead board, and no power in the Power sector. */
  powerCutSeconds: 10,
} as const;

export const COMPUTER = {
  /** Wrong this many times in a row... */
  tries: 3,
  /** ...and it stays locked for this long. */
  lockSeconds: 30,
  /** How close (metres, from the eyes) to see the screen. */
  range: 3,
} as const;

/** The code lock at the bottom of the service shaft. */
export const KEYPAD = { lockSeconds: 5 } as const;

/** The injured worker. */
export const WORKER = {
  /** Life left when somebody finds them. */
  lifeSeconds: 90,
  /** Every question costs this much of it. */
  questionSeconds: 22,
  /** Found: a player this close (metres), in the same room. */
  findMetres: 7,
  /** Who hears what they say. */
  hearMetres: 8,
  /** Seconds on the clock when they are saved, and when they die. */
  savedSeconds: 15,
  deadSeconds: -30,
  /** Seconds between two calls for help. */
  callEvery: [9, 16],
} as const;

/** Nothing but time itself takes the clock below this. */
export const CLOCK_FLOOR = 60;

/** The intercom helps a team that is stuck. */
export const HINTS = { afterSeconds: 180, costSeconds: 15 } as const;

/** How many of the last plans a new one is compared with. */
export const PLANS_REMEMBERED = 4;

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

// ---------------------------------------------------------------------------
// Movement and stamina (metres per second)
// ---------------------------------------------------------------------------

export const WALK_SPEED = 4;
export const SPRINT_SPEED = 6.2;
export const JUMP_SPEED = 5.9;

export const STAMINA = {
  /** Seconds of sprinting in a full bar. */
  sprintSeconds: 8,
  /** After stopping, this long before the bar refills. */
  waitSeconds: 1.5,
  /** Seconds from empty to full: about 12, faster standing still than walking. */
  refillStandingSeconds: 10,
  refillWalkingSeconds: 14,
  /** Whoever ran empty can sprint again from here on (share of the bar). */
  recoverAt: 0.3,
  /** Just after running empty, walking is slower for a moment. */
  slowSeconds: 3,
  slowFactor: 0.85,
  /** One jump (share of the bar). */
  jumpCost: 0.05,
  /** Breathing can be heard below this share, harder the emptier the bar (see BREATH). */
  breathBelow: 0.95,
  /** What the server lets pass beyond its own count, for delays: seconds of sprinting... */
  graceSeconds: 1.2,
  /** ...and how long until that allowance is whole again. */
  graceRefillSeconds: 20,
} as const;

/** Whoever carries one of these can't sprint. The spare fuse takes both hands. */
export const HEAVY_ITEMS = { fuse: true } as const;

/** Stairs. The gentle ramp to the pumps is not one of them. */
export const STAIRS = {
  /** Going straight up: this share of the normal speed. */
  upSpeed: 0.85,
  /** Sprinting straight up uses this many times the stamina. */
  upStamina: 1.5,
  /** Carrying something heavy, up or down: this share of the normal speed. */
  heavySpeed: 0.7,
} as const;

/** Metres per second, up and down. Whoever carries something heavy can't climb. */
export const LADDER_SPEED = 1.6;

export const FALL = {
  /** Falling this far (metres) hurts: about a jump over the railing of the upper floor. */
  hurtMetres: 3,
  /** After that a player limps for so many seconds: slower, and no sprinting. */
  limpSeconds: 4,
  limpFactor: 0.6,
} as const;

/** Basic infected (milestone 3): faster than a walk, slower than a sprint. */
export const INFECTED_SPEED = 4.4;

/**
 * For the full map (milestone 4) and the lift (milestone 5): the longest ways in metres, measured
 * along the corridors. `stamina.test.ts` checks that they fit the running speeds.
 */
export const FULL_MAP = { longestWay: 400, longestWayToLift: 230 } as const;
export const LIFT = { arrivalSeconds: 60, openSeconds: 15 } as const;

// ---------------------------------------------------------------------------
// Walkie-talkies: the only way to talk during a round
// ---------------------------------------------------------------------------

export const RADIO = {
  /** Seconds of talking in a full battery. Listening is free. */
  batterySeconds: 30,
  /** Seconds at a charging station from empty to full. */
  rechargeSeconds: 20,
  /** A radio that ran empty switches on again once it holds this many seconds. */
  restartSeconds: 3,
  /** Below this many seconds the radio beeps. */
  lowSeconds: 8,
  /** Below this the voice starts to break up. */
  breakUpSeconds: 4,
  /** Charging stations on levels 1 to 5. */
  stationsPerLevel: [3, 2, 2, 1, 0],
  /** Walking distance (metres) between any two stations, at least. */
  stationsApart: 24,
  /** How close (metres, from the middle of the body) to stand while charging. */
  stationRange: 1.7,
} as const;

// ---------------------------------------------------------------------------
// Flashlight: a battery of its own, charged at the same stations
// ---------------------------------------------------------------------------

export const FLASHLIGHT = {
  /** Seconds of light in a full battery. It drains only while on and never refills by itself. */
  batterySeconds: 180,
  /** Seconds at a charging station from empty to full. A station charges one device at a time. */
  rechargeSeconds: 30,
  /** Below this many seconds it flickers, more and more towards the end... */
  lowSeconds: 20,
  /** ...and gets weaker, down to this share of its brightness. */
  lastGlow: 0.55,
  /**
   * How much light falls on a surface. Never more than `brightness`, however close: white paper
   * stays well below the point where it glows and burns out (the bloom threshold), so the writing
   * on it can be read.
   */
  brightness: 2.8,
  /** Closer than `nearMetres` it dims smoothly, down to `nearShare` right in front of the glass. */
  nearShare: 0.78,
  nearMetres: 2.5,
  /** Half as bright at this distance, and nothing from `reach` on. */
  halfMetres: 16,
  reach: 26,
  /** The bright middle of the beam: half its opening angle in radians, and its soft edge. */
  angle: 0.42,
  softEdge: 0.65,
  /** Around it a wide, faint glow: half its opening angle, and its share of the brightness. */
  spillAngle: 0.85,
  spill: 0.16,
} as const;

// ---------------------------------------------------------------------------
// Sound (distances in metres)
// ---------------------------------------------------------------------------

export const SOUND = {
  /** `full`: full volume up to here; `silent`: nothing from here on. */
  effects: { full: 2, silent: 30 },
  footsteps: { full: 1, silent: 16 },
  /** Footsteps on metal stairs and grates carry half as far again. */
  metalSteps: { full: 1.5, silent: 24 },
  /** Something heavy falling from one floor to the next. */
  crash: { full: 2.5, silent: 34 },
  /** Someone out of breath. */
  breath: { full: 1, silent: 12 },
  /** The button of a flashlight. */
  click: { full: 0.8, silent: 9 },
  machines: { full: 4, silent: 38 },
  /** A charging station at work. */
  charger: { full: 2, silent: 30 },
  /** People calling in the building: injured workers. Players only have the radio. */
  calls: { full: 2, silent: 25 },
  /** A knob, a key or a button. */
  controls: { full: 1, silent: 14 },
  /** Alarms and the big exit door. */
  loud: { full: 6, silent: 60 },
  /** Exponent of the natural fall-off (1 is physically exact, lower carries better). */
  falloff: 0.7,
  /** Low-pass: right next to you, and at the end of a sound's reach. */
  cutoffNear: 18_000,
  cutoffFar: 1_500,
  /** Per wall and per shut door on the straight line. */
  wallGain: 0.3,
  wallCutoff: 420,
  doorGain: 0.42,
  doorCutoff: 620,
  /** Round a corner through open doorways. */
  cornerGain: 0.8,
  cornerCutoffFactor: 0.45,
  /** A shut door makes the way round this much less attractive. */
  doorDetourMetres: 14,
  /** Where a sound comes from, above or below, can be told by its tone. */
  floors: {
    /** Up to this difference in height (metres) it counts as the same floor... */
    same: 1,
    /** ...and from this one on it is fully above or below. */
    apart: 4,
    /** From above: dull and heavy, like steps on the ceiling (low-pass in Hz, bass in decibels)... */
    aboveCutoff: 1_300,
    aboveBass: 3,
    /** ...and never louder than on the own floor. */
    aboveLevel: 0.75,
    /** From below: thin, with more echo. */
    belowBass: -13,
    belowEcho: 2.4,
    /** What counts as bass (Hz). */
    bassBelow: 260,
  },
  /** Checks per second for walls and doors between a sound and the listener. */
  occlusionHz: 10,
  /** Seconds for volume and tone to follow a change. */
  smoothing: 0.09,
  /** Room size (cubic metres) from which a room echoes like a hall / like a room. */
  hallVolume: 2_200,
  roomVolume: 420,
  /** Water this deep over the floor makes a room sound flooded: dull, with a muddy echo. */
  floodedDepth: 0.35,
  floodedCutoff: 3_200,
  /** Echo per kind of room: length, volume, tone (Hz) and the gap before it starts (seconds). */
  reverb: {
    hall: { seconds: 2.1, level: 0.3, cutoff: 4_200, delay: 0.022 },
    room: { seconds: 0.8, level: 0.17, cutoff: 5_200, delay: 0.008 },
    tight: { seconds: 0.32, level: 0.12, cutoff: 5_800, delay: 0.002 },
    flooded: { seconds: 1.1, level: 0.24, cutoff: 850, delay: 0.01 },
  },
} as const;

/**
 * Out of breath: recorded breaths (CREDITS.md), each one picked, timed and levelled by how hard
 * someone breathes. Pairs are [hardly at all, right after running empty].
 */
export const BREATH = {
  /** Seconds of one breath in and out, and the pauses after them. */
  inSeconds: [1, 0.42],
  outSeconds: [1.15, 0.43],
  turnSeconds: [0.12, 0.01],
  restSeconds: [0.85, 0.03],
  /** Volume in decibels, and how bright it sounds (low-pass, Hz). */
  decibels: [-30, 0],
  cutoff: [2_600, 9_000],
  /** Breathing in is softer than breathing out. */
  inDecibels: -4,
  /** No two breaths are alike: up to this much longer or shorter, higher or lower, louder or softer. */
  varySeconds: 0.09,
  varyPitch: 0.035,
  varyDecibels: 1.5,
  /** Now and then one is deeper: one in so many. */
  deepOneIn: 7,
  /** Whoever runs breathes at least this fast (0…1), however fresh. */
  runningPace: 0.7,
  /** Seconds to get out of breath, and to calm down again. */
  riseSeconds: 1,
  calmSeconds: 2.4,
  /** Volume of your own breathing, and of someone right next to you. */
  own: 0.3,
  others: 1,
  /** While somebody talks on the radio all breathing drops to this. */
  underRadio: 0.35,
} as const;

/** Boots, and hands on the ladder: recordings, softer when walking and heavier when running. */
export const STEPS = {
  /** Metres between two steps. */
  strideMetres: { walk: 1.05, run: 1.45 },
  /** Metres a climber gets higher with every boot, two rungs of the ladder; a hand follows halfway. */
  climbMetres: 0.6,
  /** Volume in decibels, and how bright it sounds (low-pass, Hz). */
  walk: { decibels: -15, cutoff: 3_600 },
  run: { decibels: -9, cutoff: 9_500 },
  takeOff: { decibels: -18, cutoff: 3_000 },
  boot: { decibels: -14, cutoff: 6_500 },
  hand: { decibels: -15, cutoff: 7_500 },
  creak: { decibels: -22, cutoff: 2_400 },
  /** Coming down: from a small hop to a fall that hurts. */
  land: { decibels: [-11, -2], cutoff: [5_000, 11_000] },
  /** Now and then the ladder creaks: with one boot in so many. */
  creakOneIn: 9,
  /** No two are alike: up to this much higher or lower, louder or softer. */
  varyPitch: 0.05,
  varyDecibels: 2,
  /** The last few recordings are not used again, as long as there are others. */
  remember: 3,
  /** While somebody talks on the radio they drop to this. */
  underRadio: 0.5,
} as const;

/**
 * How loud players talk compared with how they usually talk: decibels, and the same as a number
 * from 0 to 1. Only this number is sent besides the voice itself.
 */
export const LOUDNESS = {
  whisper: { db: -14, level: 0.15 },
  normal: { db: 0, level: 0.5 },
  shout: { db: 12, level: 1 },
} as const;
/** The number travels as a whole number from 0 (not talking) to this. */
export const LOUDNESS_STEPS = 15;
