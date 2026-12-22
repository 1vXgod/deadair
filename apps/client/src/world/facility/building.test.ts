import { OPENINGS, ROOM_IDS, roomAt, ROOMS, type RoomId } from '@deadair/shared';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { facilityBuilding } from './building';
import { WINDOW } from './upstairs';

/** Half a wall, and a little more than the thickness of a poster. */
const WALL = 0.206;
/** The gallery is the ceiling of the generator hall: they are one space. */
const space = (room: RoomId | null) => (room === 'gallery' ? 'generator' : room);
const openings = Object.values(OPENINGS);

/** Frames go through the wall, of course. */
const inFrame = ({ x, y, z }: Vector3) =>
  openings.some(
    (o) =>
      Math.hypot(o.x - x, o.z - z) < o.width / 2 + 0.8 && y > o.y - 0.1 && y < o.y + o.height + 0.9,
  ) ||
  (Math.abs(z - ROOMS.gallery.maxZ) < 0.3 && Math.abs(x - WINDOW.at) < WINDOW.width / 2 + 0.2);

describe('the building', () => {
  it.each(ROOM_IDS)('keeps what belongs to the room %s out of the others', (id) => {
    const outside = new Set<string>();
    for (const [surface, geometry] of facilityBuilding().rooms.find((r) => r.id === id)!.meshes) {
      const p = geometry.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const v = new Vector3().fromBufferAttribute(p, i);
        const other = roomAt(v);
        if (!other || space(other) === space(id) || inFrame(v)) continue;
        const r = ROOMS[other];
        const deep = Math.min(v.x - r.minX, r.maxX - v.x, v.z - r.minZ, r.maxZ - v.z);
        if (deep < WALL || v.y < r.floor + 0.03 || v.y > r.ceiling - 0.02) continue;
        outside.add(
          `${surface} in ${other} at ${v
            .toArray()
            .map((n) => n.toFixed(1))
            .join()}`,
        );
      }
    }
    expect([...outside]).toEqual([]);
  });
});
