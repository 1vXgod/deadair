import { schema, t, type SchemaType } from '@colyseus/schema';
import {
  COMPUTER_STATUSES,
  DEVICES,
  DOOR_FIELDS,
  DOOR_IDS,
  DOOR_STATUSES,
  EXIT_STATUSES,
  FUSE_STATUSES,
  GAME_PHASES,
  GENERATOR_STATUSES,
  LOSS_REASONS,
  MEDKIT_STATUSES,
  PUMP_STATUSES,
  quantizePosition,
  WORKER_STATUSES,
  WORKER_TOPICS,
  type GameView,
} from '@deadair/shared';

export const StationState = schema(
  {
    /** Index into STATION_SPOTS. */
    spot: t.uint8(),
    /** Session id of whoever is charging, or ''. */
    user: t.string(),
    /** Index into DEVICES: what of theirs is in it. */
    device: t.uint8(),
  },
  'StationState',
);
export type StationState = SchemaType<typeof StationState>;

/** Synced mirror of GameView: small integers, so an idle facility costs nothing. */
export const GameState = schema(
  {
    phase: t.uint8(),
    practice: t.boolean(),
    minPlayers: t.uint8(),
    botsAllowed: t.boolean(),
    /** RoundSetup as JSON: changes once a round, and with new relay rows. */
    setup: t.string(),
    round: t.uint16(),
    roundSeconds: t.uint16(),
    timeLeft: t.uint16(),
    /** Water level × 1000. */
    water: t.uint16(),
    fuse: t.uint8(),
    fuseHolder: t.string(),
    fuseX: t.int16(),
    fuseY: t.int16(),
    fuseZ: t.int16(),
    documentSpot: t.uint8(),
    generator: t.uint8(),
    generatorProgress: t.uint8(),
    fuel: t.uint8(),
    cooling: t.boolean(),
    powerCut: t.boolean(),
    pump: t.uint8(),
    valveEngaged: t.boolean(),
    panelEngaged: t.boolean(),
    /** Percent. */
    pumpProgress: t.uint8(),
    solo: t.boolean(),
    relays: t.boolean(),
    relaysLocked: t.boolean(),
    computer: t.uint8(),
    worker: t.uint8(),
    /** Percent. */
    workerLife: t.uint8(),
    workerAsked: t.boolean(),
    workerShaft: t.boolean(),
    /** Index into WORKER_TOPICS plus one; 0 is none. */
    workerTopic: t.uint8(),
    medkit: t.uint8(),
    medkitHolder: t.string(),
    medkitX: t.int16(),
    medkitY: t.int16(),
    medkitZ: t.int16(),
    exit: t.uint8(),
    doorGenerator: t.uint8(),
    doorControl: t.uint8(),
    doorPump: t.uint8(),
    doorSwitchroom: t.uint8(),
    doorOffice: t.uint8(),
    doorPumpoffice: t.uint8(),
    doorHatch: t.uint8(),
    radioSpeaker: t.string(),
    stations: t.array(StationState),
    lossReason: t.uint8(),
    duration: t.uint16(),
  },
  'GameState',
);
export type GameState = SchemaType<typeof GameState>;

/** The setup is replaced, never changed, so its text is only made once. */
const texts = new WeakMap<object, string>();
function setupText(setup: GameView['setup']): string {
  if (!setup) return '';
  let text = texts.get(setup);
  if (text === undefined) texts.set(setup, (text = JSON.stringify(setup)));
  return text;
}

/** Copies the round into the synced state. Unchanged fields produce no network traffic. */
export function syncGameState(state: GameState, view: GameView): void {
  state.phase = GAME_PHASES.indexOf(view.phase);
  state.practice = view.practice;
  state.minPlayers = view.minPlayers;
  state.botsAllowed = view.botsAllowed;
  state.setup = setupText(view.setup);
  state.round = view.round;
  state.roundSeconds = view.roundSeconds;
  state.timeLeft = view.timeLeft;
  state.water = Math.round(view.water * 1000);
  state.fuse = FUSE_STATUSES.indexOf(view.fuse);
  state.fuseHolder = view.fuseHolder;
  state.fuseX = quantizePosition(view.fusePosition.x);
  state.fuseY = quantizePosition(view.fusePosition.y);
  state.fuseZ = quantizePosition(view.fusePosition.z);
  state.documentSpot = view.documentSpot;
  state.generator = GENERATOR_STATUSES.indexOf(view.generator);
  state.generatorProgress = view.generatorProgress;
  state.fuel = view.fuel;
  state.cooling = view.cooling;
  state.powerCut = view.powerCut;
  state.pump = PUMP_STATUSES.indexOf(view.pump);
  state.valveEngaged = view.valveEngaged;
  state.panelEngaged = view.panelEngaged;
  state.pumpProgress = Math.round(view.pumpProgress * 100);
  state.solo = view.solo;
  state.relays = view.relays;
  state.relaysLocked = view.relaysLocked;
  state.computer = COMPUTER_STATUSES.indexOf(view.computer);
  state.worker = WORKER_STATUSES.indexOf(view.worker);
  state.workerLife = Math.round(view.workerLife * 100);
  state.workerAsked = view.workerAsked;
  state.workerShaft = view.workerShaft;
  state.workerTopic = view.workerTopic === null ? 0 : WORKER_TOPICS.indexOf(view.workerTopic) + 1;
  state.medkit = MEDKIT_STATUSES.indexOf(view.medkit);
  state.medkitHolder = view.medkitHolder;
  state.medkitX = quantizePosition(view.medkitPosition.x);
  state.medkitY = quantizePosition(view.medkitPosition.y);
  state.medkitZ = quantizePosition(view.medkitPosition.z);
  state.exit = EXIT_STATUSES.indexOf(view.exit);
  for (const id of DOOR_IDS) state[DOOR_FIELDS[id]] = DOOR_STATUSES.indexOf(view.doors[id]);
  state.radioSpeaker = view.radioSpeaker;
  while (state.stations.length > view.stations.length) state.stations.pop();
  view.stations.forEach(({ spot, user, device }, i) => {
    let station = state.stations[i];
    if (!station) state.stations.push((station = new StationState()));
    station.spot = spot;
    station.user = user;
    station.device = DEVICES.indexOf(device);
  });
  state.lossReason = LOSS_REASONS.indexOf(view.lossReason);
  state.duration = view.duration;
}
