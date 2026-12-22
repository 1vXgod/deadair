import { schema, t, type SchemaType } from '@colyseus/schema';
import {
  DEVICES,
  DOOR_FIELDS,
  DOOR_IDS,
  DOOR_STATUSES,
  EXIT_STATUSES,
  FUSE_STATUSES,
  GAME_PHASES,
  GENERATOR_STATUSES,
  LOSS_REASONS,
  PUMP_STATUSES,
  quantizePosition,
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
    pump: t.uint8(),
    valveEngaged: t.boolean(),
    panelEngaged: t.boolean(),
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

/** Copies the round into the synced state. Unchanged fields produce no network traffic. */
export function syncGameState(state: GameState, view: GameView): void {
  state.phase = GAME_PHASES.indexOf(view.phase);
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
  state.pump = PUMP_STATUSES.indexOf(view.pump);
  state.valveEngaged = view.valveEngaged;
  state.panelEngaged = view.panelEngaged;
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
