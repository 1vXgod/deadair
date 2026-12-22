import {
  DOCUMENT_SPOTS,
  doorsBetween,
  INTERACT_POINTS,
  INTERACT_RANGE,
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
  'door.generator': 1.25,
  'door.control': 1.25,
  'door.pump': 1.25,
};
const AIM_DEFAULT = 0.55;

/** Everything that can be used right now, given the state of the round. */
export function usable(view: GameView, sessionId: string | null): (Target & { at: Point3 })[] {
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
  for (const door of ['generator', 'control', 'pump'] as const) {
    const status = view.doors[door];
    add(
      `door.${door}`,
      status === 'open' ? 'door.close' : status === 'locked' ? 'door.locked' : 'door.open',
      INTERACT_POINTS[`door.${door}`],
    );
  }
  return list;
}

/**
 * The thing under the crosshair: in reach, in front, close to the view ray and not
 * behind a shut door. The server repeats the reach and door checks.
 */
export function findTarget(
  view: GameView,
  sessionId: string | null,
  eye: Point3,
  forward: Point3,
): Target | null {
  let best: Target | null = null;
  let bestScore = Infinity;
  for (const item of usable(view, sessionId)) {
    const dx = item.at.x - eye.x;
    const dy = item.at.y - eye.y;
    const dz = item.at.z - eye.z;
    const distance = Math.hypot(dx, dy, dz);
    if (distance > INTERACT_RANGE) continue;
    const along = dx * forward.x + dy * forward.y + dz * forward.z;
    if (along <= 0) continue;
    const isDoor = item.id.startsWith('door.');
    const aim = AIM[item.id] ?? AIM_DEFAULT;
    const off = Math.sqrt(Math.max(0, distance * distance - along * along));
    if (off > aim) continue;
    if (!isDoor && doorsBetween(eye, item.at).some((door) => view.doors[door] !== 'open')) {
      continue;
    }
    // Small things win over the door they are next to.
    const score = off / aim + (isDoor ? 1 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = { id: item.id, label: item.label };
    }
  }
  return best;
}
