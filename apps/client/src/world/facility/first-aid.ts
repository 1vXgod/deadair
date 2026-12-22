import { MEDKIT_SPOTS, type RoomId } from '@deadair/shared';
import type { Kit } from './kit';

const GREEN = '#1c7a45';
const WHITE = '#e9ede6';

/** The white cross on green of first-aid signs. */
function cross(kit: Kit, size: number, y: number, z: number) {
  kit.box('paint', GREEN, [size, size, 0.02], [0, y, z], { bevel: 0.006 });
  const [long, wide] = [size * 0.66, size * 0.21];
  kit.box('dark', WHITE, [long, wide, 0.012], [0, y, z + 0.011], { bevel: 0.002 });
  kit.box('dark', WHITE, [wide, long, 0.012], [0, y, z + 0.011], { bevel: 0.002 });
}

/** Boxes without a door: one sees from afar whether there is a medkit in it. */
export function firstAidBoxes(kit: Kit, room: RoomId) {
  for (const spot of MEDKIT_SPOTS) {
    if (spot.room !== room) continue;
    kit.at([spot.x, spot.y, spot.z], spot.rotationY, () => {
      // The wall is 10 cm behind the point.
      kit.box('dark', '#c9cec8', [0.46, 0.36, 0.02], [0, 0, -0.09], { bevel: 0.004 });
      for (const s of [-1, 1]) {
        kit.box('paint', WHITE, [0.02, 0.38, 0.22], [s * 0.23, 0, 0.01], { bevel: 0.006 });
        kit.box('paint', WHITE, [0.48, 0.02, 0.22], [0, s * 0.18, 0.01], { bevel: 0.006 });
      }
      cross(kit, 0.24, 0.35, -0.085);
    });
  }
}

/** The medkit: a green case with a handle, 32 cm wide. */
export function buildMedkit(kit: Kit) {
  kit.box('paint', GREEN, [0.34, 0.24, 0.13], [0, 0, 0], { bevel: 0.03 });
  kit.box('dark', '#14301f', [0.345, 0.02, 0.135], [0, 0.03, 0], { bevel: 0.004 });
  for (const s of [-1, 1]) {
    kit.box('steel', '#a9afb9', [0.03, 0.05, 0.012], [s * 0.1, 0.03, 0.07], { bevel: 0.003 });
    kit.box('dark', '#1b1e23', [0.02, 0.045, 0.025], [s * 0.065, 0.135, 0], { bevel: 0.004 });
  }
  kit.box('dark', '#1b1e23', [0.15, 0.022, 0.028], [0, 0.16, 0], { bevel: 0.006 });
  cross(kit, 0.13, -0.045, 0.062);
}
