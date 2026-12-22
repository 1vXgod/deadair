import {
  DOCUMENT_SPOTS,
  DOOR_IDS,
  DOORS,
  HOLD_IDS,
  INTERACT_POINTS,
  INTERACT_RANGE,
  roomPowered,
  shutOpenings,
  START_BUTTONS,
  withinReach,
  WORKER_SPOTS,
  type DoorId,
  type GameView,
  type HoldId,
  type InteractableId,
  type Point3,
} from '@deadair/shared';

/** What pressing E would do, shown in the prompt (`game.use.*` strings). */
export type InteractionLabel =
  | 'fuse.take'
  | 'fuse.install'
  | 'fuse.missing'
  | 'document.read'
  | 'document.manual'
  | 'door.open'
  | 'door.close'
  | 'door.locked'
  | 'hatch.open'
  | 'hatch.bolted'
  | 'switch.red'
  | 'switch.yellow'
  | 'switch.blue'
  | 'machine.fuel'
  | 'machine.coolingOn'
  | 'machine.coolingOff'
  | 'start.green'
  | 'start.white'
  | 'start.red'
  | 'pump.valve'
  | 'pump.left'
  | 'pump.right'
  | 'pump.panel'
  | 'pump.lever'
  | 'pump.leverLocked'
  | 'relays'
  | 'computer'
  | 'computer.off'
  | 'keypad'
  | 'medkit.take'
  | 'worker'
  | 'exit.override';

export interface Target {
  id: InteractableId;
  label: InteractionLabel;
}

/** Used for as long as E is held, not by pressing it. */
export function holdTarget(target: Target | null): HoldId | null {
  return HOLD_IDS.find((id) => id === target?.id) ?? null;
}

/** How far (metres) the crosshair may be off the middle of a thing. */
const AIM: Partial<Record<InteractableId, number>> = {
  'generator.red': 0.34,
  'generator.yellow': 0.34,
  'generator.blue': 0.34,
  'generator.fuel': 0.27,
  'generator.cooling': 0.24,
  'start.green': 0.2,
  'start.white': 0.2,
  'start.red': 0.2,
  'pump.valve': 0.34,
  'pump.left': 0.3,
  'pump.right': 0.3,
  'pump.lever': 0.32,
  'pump.panel': 0.4,
  relays: 0.85,
  keypad: 0.3,
  medkit: 0.45,
  worker: 0.8,
  'door.hatch': 0.75,
};
const AIM_DEFAULT = 0.55;
const AIM_DOOR = 1.25;

const doorOf = (id: InteractableId): DoorId | undefined =>
  id.startsWith('door.') ? (id.slice(5) as DoorId) : undefined;

/** Everything that can be used right now by someone whose eyes are at `eye`. */
export function usable(
  view: GameView,
  sessionId: string | null,
  eye: Point3,
): (Target & { at: Point3 })[] {
  const list: (Target & { at: Point3 })[] = [];
  const add = (id: InteractableId, label: InteractionLabel, at: Point3) =>
    list.push({ id, label, at });
  const fixed = (id: keyof typeof INTERACT_POINTS, label: InteractionLabel) =>
    add(id, label, INTERACT_POINTS[id]);
  const carrying = view.fuse === 'carried' && view.fuseHolder === sessionId;
  const { setup } = view;

  if (view.fuse === 'world') add('fuse', 'fuse.take', view.fusePosition);
  const sheet = DOCUMENT_SPOTS[view.documentSpot];
  if (sheet)
    add('document', setup?.start === 'manual' ? 'document.manual' : 'document.read', sheet);
  if (view.fuse !== 'installed') {
    fixed('generator.fuse', carrying ? 'fuse.install' : 'fuse.missing');
  }
  if (view.generator !== 'running' && view.generator !== 'starting') {
    if (setup?.start === 'manual') {
      fixed('generator.fuel', 'machine.fuel');
      fixed('generator.cooling', view.cooling ? 'machine.coolingOff' : 'machine.coolingOn');
      for (const [id, color] of START_BUTTONS) fixed(id, `start.${color}`);
    } else {
      for (const color of ['red', 'yellow', 'blue'] as const) {
        fixed(`generator.${color}`, `switch.${color}`);
      }
    }
  }
  if (view.pump !== 'running') {
    for (const id of HOLD_IDS) fixed(id, id);
    fixed('pump.lever', view.solo ? 'pump.lever' : 'pump.leverLocked');
  }
  if (!view.relays) fixed('relays', 'relays');
  fixed('computer', roomPowered(view, 'office') ? 'computer' : 'computer.off');
  if (view.doors.hatch !== 'open') fixed('keypad', 'keypad');
  if (view.medkit === 'world' && setup) add('medkit', 'medkit.take', view.medkitPosition);
  if (setup && (view.worker === 'waiting' || view.worker === 'found')) {
    add('worker', 'worker', WORKER_SPOTS[setup.worker.spot]!);
  }
  if (view.exit !== 'open') fixed('exit.override', 'exit.override');
  for (const door of DOOR_IDS) {
    const status = view.doors[door];
    const at = INTERACT_POINTS[`door.${door}`];
    if (door !== 'hatch') {
      add(
        `door.${door}`,
        status === 'open' ? 'door.close' : status === 'locked' ? 'door.locked' : 'door.open',
        at,
      );
    } else if (status !== 'open') {
      // The bolt is on the side of the shaft. Once open, the hatch stays open.
      add('door.hatch', eye.z < DOORS.hatch.z ? 'hatch.open' : 'hatch.bolted', at);
    }
  }
  return list;
}

/**
 * The thing under the crosshair: in reach, in front, close to the view ray and not behind a
 * wall, a floor or a shut door. The server repeats all but the crosshair.
 */
export function findTarget(
  view: GameView,
  sessionId: string | null,
  eye: Point3,
  forward: Point3,
): Target | null {
  let best: Target | null = null;
  let bestScore = Infinity;
  const shut = shutOpenings(view);
  for (const item of usable(view, sessionId, eye)) {
    const dx = item.at.x - eye.x;
    const dy = item.at.y - eye.y;
    const dz = item.at.z - eye.z;
    const distance = Math.hypot(dx, dy, dz);
    if (distance > INTERACT_RANGE) continue;
    const along = dx * forward.x + dy * forward.y + dz * forward.z;
    if (along <= 0) continue;
    const door = doorOf(item.id);
    const aim = AIM[item.id] ?? (door ? AIM_DOOR : AIM_DEFAULT);
    const off = Math.sqrt(Math.max(0, distance * distance - along * along));
    if (off > aim) continue;
    if (!withinReach(eye, item.at, shut, door)) continue;
    // Small things win over the door they are next to.
    const score = off / aim + (door ? 1 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = { id: item.id, label: item.label };
    }
  }
  return best;
}
