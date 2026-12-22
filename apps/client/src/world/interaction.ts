import {
  DOCUMENT_SPOTS,
  DOOR_IDS,
  DOORS,
  INTERACT_POINTS,
  INTERACT_RANGE,
  shutOpenings,
  withinReach,
  type DoorId,
  type GameView,
  type InteractableId,
  type Point3,
} from '@deadair/shared';

/** What pressing E would do, shown in the prompt (`game.use.*` strings). */
export type InteractionLabel =
  | 'fuse.take'
  | 'fuse.install'
  | 'fuse.missing'
  | 'document.read'
  | 'door.open'
  | 'door.close'
  | 'door.locked'
  | 'hatch.open'
  | 'hatch.bolted'
  | 'switch.red'
  | 'switch.yellow'
  | 'switch.blue'
  | 'pump.valve'
  | 'pump.panel'
  | 'exit.override';

export interface Target {
  id: InteractableId;
  label: InteractionLabel;
}

/** How far (metres) the crosshair may be off the middle of a thing. */
const AIM: Partial<Record<InteractableId, number>> = {
  'generator.red': 0.34,
  'generator.yellow': 0.34,
  'generator.blue': 0.34,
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
  const carrying = view.fuse === 'carried' && view.fuseHolder === sessionId;

  if (view.fuse === 'world') add('fuse', 'fuse.take', view.fusePosition);
  const sheet = DOCUMENT_SPOTS[view.documentSpot];
  if (sheet) add('document', 'document.read', sheet);
  if (view.fuse !== 'installed') {
    add(
      'generator.fuse',
      carrying ? 'fuse.install' : 'fuse.missing',
      INTERACT_POINTS['generator.fuse'],
    );
  }
  if (view.generator !== 'running' && view.generator !== 'starting') {
    for (const color of ['red', 'yellow', 'blue'] as const) {
      add(`generator.${color}`, `switch.${color}`, INTERACT_POINTS[`generator.${color}`]);
    }
  }
  if (view.pump !== 'running') {
    add('pump.valve', 'pump.valve', INTERACT_POINTS['pump.valve']);
    add('pump.panel', 'pump.panel', INTERACT_POINTS['pump.panel']);
  }
  if (view.exit !== 'open') {
    add('exit.override', 'exit.override', INTERACT_POINTS['exit.override']);
  }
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
