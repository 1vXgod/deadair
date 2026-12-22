import {
  DOORS,
  EXIT_DOOR,
  FUSE_SPOTS,
  LOWER_FLOOR,
  OPENINGS,
  RAMP,
  ROOM_IDS,
  ROOMS,
  type RoomId,
} from '@deadair/shared';
import type { BufferGeometry } from 'three';
import { FIXTURES } from './fixtures';
import { Kit, type BoxCollider, type Surface, type Vec } from './kit';
import { seeded } from './textures';

/** The static building: everything that never moves, merged per room and surface. */
export interface Building {
  rooms: { id: RoomId; meshes: [Surface, BufferGeometry][] }[];
  colliders: BoxCollider[];
}

// Muted industrial colours; saturation comes from the lights.
const CONCRETE = '#a2a6ad';
const CONCRETE_DARK = '#6f747d';
const CEILING = '#565b64';
const STEEL = '#8b9099';
const IRON = '#4a4f58';
const BLACK = '#1c1f24';
const YELLOW = '#f2b416';
const ORANGE = '#cf5f1e';
const RED_PAINT = '#a3221b';
const NAVY = '#33435e';
const GREEN_PAINT = '#4b6a55';
const CREAM = '#c9c4b4';

const T = 0.4; // wall thickness, centred on the room boundary

type Side = 'north' | 'south' | 'west' | 'east';

interface Opening {
  /** Position along the wall (world x or z). */
  at: number;
  width: number;
  /** Top of the opening, world y. */
  top: number;
}

const gap = (o: {
  axis: 'x' | 'z';
  x: number;
  z: number;
  width: number;
  height: number;
}): Opening => ({
  at: o.axis === 'x' ? o.z : o.x,
  width: o.width,
  top: o.height,
});

/** One wall on a room boundary, with openings cut out, plus its colliders. */
function wall(
  kit: Kit,
  axis: 'x' | 'z',
  fixed: number,
  from: number,
  to: number,
  bottom: number,
  top: number,
  openings: Opening[] = [],
  tint = CONCRETE,
) {
  const piece = (a: number, b: number, y0: number, y1: number) => {
    if (b - a < 0.02 || y1 - y0 < 0.02) return;
    const length = b - a;
    const mid = (a + b) / 2;
    const y = (y0 + y1) / 2;
    if (axis === 'x')
      kit.box('wall', tint, [length, y1 - y0, T], [mid, y, fixed], { bevel: 0.004, solid: true });
    else
      kit.box('wall', tint, [T, y1 - y0, length], [fixed, y, mid], { bevel: 0.004, solid: true });
  };
  let cursor = from;
  for (const o of [...openings].sort((a, b) => a.at - b.at)) {
    piece(cursor, o.at - o.width / 2, bottom, top);
    piece(o.at - o.width / 2, o.at + o.width / 2, o.top, top);
    cursor = o.at + o.width / 2;
  }
  piece(cursor, to, bottom, top);
}

/**
 * Local frame of a wall's inner face: x runs along the wall (0 = middle), y is world
 * height, +z points into the room.
 */
function onWall(kit: Kit, room: RoomId, side: Side, build: (length: number) => void) {
  const r = ROOMS[room];
  const cx = (r.minX + r.maxX) / 2;
  const cz = (r.minZ + r.maxZ) / 2;
  const w = r.maxX - r.minX;
  const d = r.maxZ - r.minZ;
  if (side === 'north') kit.at([cx, 0, r.minZ + T / 2], 0, () => build(w));
  else if (side === 'south') kit.at([cx, 0, r.maxZ - T / 2], Math.PI, () => build(w));
  else if (side === 'west') kit.at([r.minX + T / 2, 0, cz], Math.PI / 2, () => build(d));
  else kit.at([r.maxX - T / 2, 0, cz], -Math.PI / 2, () => build(d));
}

function slab(
  kit: Kit,
  surface: Surface,
  tint: string,
  room: RoomId,
  y: number,
  thickness: number,
) {
  const r = ROOMS[room];
  const size: Vec = [r.maxX - r.minX + T, thickness, r.maxZ - r.minZ + T];
  const position: Vec = [(r.minX + r.maxX) / 2, y, (r.minZ + r.maxZ) / 2];
  kit.box(surface, tint, size, position, { bevel: 0.004, solid: true });
}

/** I-beam under the ceiling. */
function beam(kit: Kit, axis: 'x' | 'z', length: number, position: Vec, tint = IRON, scale = 1) {
  const [x, y, z] = position;
  const plate = (w: number, h: number, dy: number) =>
    kit.box(
      'paint',
      tint,
      axis === 'x' ? [length, h * scale, w * scale] : [w * scale, h * scale, length],
      [x, y + dy * scale, z],
    );
  plate(0.36, 0.05, 0.2);
  plate(0.09, 0.4, 0);
  plate(0.36, 0.05, -0.2);
}

function duct(
  kit: Kit,
  axis: 'x' | 'z',
  length: number,
  size: number,
  position: Vec,
  tint: string,
) {
  const [x, y, z] = position;
  const dims = (l: number, s: number): Vec => (axis === 'x' ? [l, s, s] : [s, s, l]);
  kit.box('paint', tint, dims(length, size), position, { bevel: 0.03 });
  const n = Math.max(2, Math.round(length / 1.7));
  for (let i = 0; i <= n; i++) {
    const o = -length / 2 + (length * i) / n;
    kit.box('steel', IRON, dims(0.07, size + 0.1), axis === 'x' ? [x + o, y, z] : [x, y, z + o]);
  }
}

function cableTray(kit: Kit, axis: 'x' | 'z', length: number, position: Vec) {
  const [x, y, z] = position;
  const along = (l: number, h: number, w: number): Vec => (axis === 'x' ? [l, h, w] : [w, h, l]);
  const side = (o: number): Vec => (axis === 'x' ? [x, y, z + o] : [x + o, y, z]);
  kit.box('steel', IRON, along(length, 0.09, 0.03), side(-0.2));
  kit.box('steel', IRON, along(length, 0.09, 0.03), side(0.2));
  const tints = ['#22262d', '#7d1f18', '#22262d', '#8a6416', '#2a3a55'];
  for (const [i, tint] of tints.entries()) {
    const p = side(-0.14 + i * 0.07);
    kit.cylinder('dark', tint, 0.028, length, [p[0], p[1] + 0.02, p[2]], { axis, sides: 6 });
  }
}

/** Steel frame, threshold and header lamp housing around a doorway. */
function doorFrame(kit: Kit, spec: (typeof DOORS)['pump'], tint: string) {
  const turn = spec.axis === 'x' ? Math.PI / 2 : 0;
  kit.at([spec.x, spec.y, spec.z], turn, () => {
    const w = spec.width;
    const h = spec.height;
    for (const s of [-1, 1]) {
      kit.box('paint', tint, [0.3, h + 0.3, T + 0.26], [s * (w / 2 + 0.12), (h + 0.3) / 2, 0], {
        bevel: 0.05,
        solid: true,
      });
      kit.box('hazard', '#ffffff', [0.31, 0.9, T + 0.27], [s * (w / 2 + 0.12), 0.62, 0], {
        bevel: 0.05,
      });
    }
    kit.box('paint', tint, [w + 0.54, 0.34, T + 0.26], [0, h + 0.14, 0], { bevel: 0.05 });
    kit.box('tread', STEEL, [w, 0.03, T + 0.5], [0, 0.005, 0]);
  });
}

/** Closed door-side cabinet with vents, handle, and warning lamp. Front faces +z. */
function cabinet(
  kit: Kit,
  tint: string,
  w: number,
  h: number,
  d: number,
  x: number,
  z: number,
  y = 0,
) {
  kit.box('paint', tint, [w, h, d], [x, y + h / 2 + 0.06, z], { bevel: 0.03, solid: true });
  kit.box('dark', BLACK, [w * 0.96, 0.07, d * 0.94], [x, y + 0.035, z]);
  const doors = w > 0.95 ? 2 : 1;
  for (let i = 0; i < doors; i++) {
    const dw = (w - 0.1) / doors;
    const dx = x - w / 2 + 0.05 + dw * (i + 0.5);
    kit.box(
      'paint',
      tint,
      [dw - 0.05, h - 0.16, 0.035],
      [dx, y + h / 2 + 0.06, z + d / 2 + 0.012],
      { bevel: 0.014 },
    );
    kit.box(
      'steel',
      STEEL,
      [0.035, 0.2, 0.05],
      [dx + (dw / 2 - 0.09) * (i === 0 && doors > 1 ? 1 : -1), y + h * 0.55, z + d / 2 + 0.05],
    );
    for (let k = 0; k < 5; k++) {
      kit.box(
        'dark',
        BLACK,
        [dw * 0.56, 0.018, 0.012],
        [dx, y + h * 0.86 - k * 0.045, z + d / 2 + 0.034],
        { bevel: 0 },
      );
    }
  }
}

function crate(kit: Kit, tint: string, s: number, x: number, y: number, z: number, turn = 0) {
  kit.at([x, y, z], turn, () => {
    kit.box('paint', tint, [s, s * 0.8, s], [0, s * 0.4, 0], { bevel: 0.03, solid: true });
    for (const o of [-1, 1]) {
      kit.box('paint', IRON, [s + 0.04, 0.07, s + 0.04], [0, s * 0.4 + o * s * 0.32, 0]);
      kit.box('steel', STEEL, [0.07, s * 0.82, s + 0.05], [o * s * 0.36, s * 0.4, 0]);
    }
    kit.box('steel', IRON, [s * 0.3, 0.05, 0.06], [0, s * 0.55, s / 2 + 0.03]);
  });
}

function barrel(kit: Kit, tint: string, x: number, y: number, z: number) {
  kit.cylinder('paint', tint, 0.31, 0.92, [x, y + 0.46, z], { sides: 18, solid: true });
  for (const h of [0.03, 0.31, 0.61, 0.9]) {
    kit.cylinder('paint', tint, 0.33, 0.045, [x, y + h, z], { sides: 18 });
  }
  kit.cylinder('steel', IRON, 0.05, 0.03, [x + 0.15, y + 0.935, z], { sides: 8 });
}

function shelf(kit: Kit, w: number, x: number, y: number, z: number, turn: number, seed: number) {
  const random = seeded(seed);
  kit.at([x, y, z], turn, () => {
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        kit.box('paint', NAVY, [0.06, 1.95, 0.06], [sx * (w / 2 - 0.03), 0.975, sz * 0.24]);
    for (const h of [0.14, 0.9, 1.5]) {
      kit.box('steel', STEEL, [w, 0.045, 0.54], [0, h, 0]);
      if (h === 0.9) continue; // the middle shelf stays clear: things get found here
      let cx = -w / 2 + 0.16;
      while (cx < w / 2 - 0.2) {
        const bw = 0.16 + random() * 0.26;
        const bh = 0.12 + random() * 0.24;
        const tint = [CREAM, ORANGE, NAVY, IRON, GREEN_PAINT, RED_PAINT][Math.floor(random() * 6)]!;
        kit.box(
          'paint',
          tint,
          [bw, bh, 0.3 + random() * 0.12],
          [cx + bw / 2, h + bh / 2 + 0.02, 0],
        );
        cx += bw + 0.05 + random() * 0.14;
      }
    }
    kit.solid([w, 1.95, 0.56], [0, 0.975, 0]);
  });
}

/** Pilasters, kick plates, bumper rail and a stripe: what makes a flat wall industrial. */
function dress(
  kit: Kit,
  length: number,
  floor: number,
  top: number,
  options: { every: number; skip?: [number, number][]; stripe?: string; pilaster?: string },
) {
  const { every, skip = [], stripe, pilaster = CONCRETE_DARK } = options;
  const blocked = (x: number, half: number) => skip.some(([a, b]) => x + half > a && x - half < b);
  const n = Math.max(1, Math.round(length / every));
  const step = length / n;
  for (let i = 0; i <= n; i++) {
    const x = -length / 2 + i * step;
    if (blocked(x, 0.3)) continue;
    kit.box('wall', pilaster, [0.5, top - floor, 0.3], [x, (top + floor) / 2, 0.12], {
      bevel: 0.05,
    });
    kit.box('steel', IRON, [0.6, 0.3, 0.4], [x, floor + 0.15, 0.14], { bevel: 0.04 });
  }
  // Rails run between the pilasters, broken where there is a doorway.
  const segments: [number, number][] = [];
  let cursor = -length / 2;
  for (const [a, b] of [...skip].sort((p, q) => p[0] - q[0])) {
    if (a > cursor) segments.push([cursor, a]);
    cursor = Math.max(cursor, b);
  }
  if (cursor < length / 2) segments.push([cursor, length / 2]);
  for (const [a, b] of segments) {
    const w = b - a;
    if (w < 0.4) continue;
    const x = (a + b) / 2;
    kit.box('paint', IRON, [w, 0.28, 0.07], [x, floor + 0.14, 0.04]);
    if (stripe) {
      kit.box('paint', stripe, [w, 0.34, 0.03], [x, floor + 1.05, 0.02], { bevel: 0.008 });
      kit.box('steel', STEEL, [w, 0.07, 0.1], [x, floor + 1.27, 0.06]);
      kit.box('steel', STEEL, [w, 0.07, 0.1], [x, floor + 0.83, 0.06]);
    }
  }
}

function hall(kit: Kit) {
  const r = ROOMS.hall;
  slab(kit, 'floor', '#a9acb2', 'hall', -0.2, 0.4);
  slab(kit, 'wall', CEILING, 'hall', r.ceiling + 0.2, 0.4);
  wall(kit, 'x', r.minZ, r.minX, r.maxX, 0, r.ceiling, [
    { at: 0, width: EXIT_DOOR.width, top: EXIT_DOOR.height },
  ]);
  wall(kit, 'x', r.maxZ, r.minX, r.maxX, 0, r.ceiling, [gap(OPENINGS.south)]);
  wall(kit, 'z', r.minX, r.minZ, r.maxZ, 0, r.ceiling, [gap(OPENINGS.west)]);
  wall(kit, 'z', r.maxX, r.minZ, r.maxZ, 0, r.ceiling, [gap(OPENINGS.east)]);

  const stripe = RED_PAINT;
  onWall(kit, 'hall', 'north', (l) =>
    dress(kit, l, 0, r.ceiling, { every: 4.4, skip: [[-10.6, 2.9]], stripe }),
  );
  onWall(kit, 'hall', 'south', (l) =>
    dress(kit, l, 0, r.ceiling, { every: 4.4, skip: [[-2.6, 2.6]], stripe }),
  );
  onWall(kit, 'hall', 'west', (l) =>
    dress(kit, l, 0, r.ceiling, { every: 6.6, skip: [[-2.4, 2.4]], stripe }),
  );
  onWall(kit, 'hall', 'east', (l) =>
    dress(kit, l, 0, r.ceiling, { every: 6.6, skip: [[-2.4, 2.4]], stripe }),
  );

  // Upper structure: ring beam, ceiling beams, ducts, pipes and trays.
  for (const x of [-10.55, 10.55]) beam(kit, 'z', 19.6, [x, 5.05, 0], '#5b616b', 1.2);
  for (const z of [-9.55, 9.55]) beam(kit, 'x', 21.6, [0, 5.05, z], '#5b616b', 1.2);
  for (const x of [-7.4, -3.7, 3.7, 7.4]) beam(kit, 'z', 19.8, [x, 6.72, 0]);
  for (const z of [-6.4, 6.4]) beam(kit, 'x', 21.8, [0, 6.35, z], IRON, 1.1);
  duct(kit, 'z', 19.4, 0.95, [-9.2, 6.15, 0], '#8c3029');
  duct(kit, 'z', 19.4, 0.8, [9.3, 6.2, 0], '#6d737d');
  duct(kit, 'x', 7, 0.7, [-5.5, 5.9, -8.3], '#6d737d');
  cableTray(kit, 'x', 21, [0, 5.75, 8.7]);
  cableTray(kit, 'z', 19, [6.1, 6.2, 0]);
  kit.pipe('paint', '#93332b', 0.13, [
    [-10.3, 4.55, 9.6],
    [-10.3, 4.55, 2.6],
    [-10.3, 5.6, 2.6],
    [-10.3, 5.6, -2.6],
    [-10.3, 4.55, -2.6],
    [-10.3, 4.55, -9.6],
  ]);
  kit.pipe('steel', STEEL, 0.09, [
    [10.35, 4.6, 9.6],
    [10.35, 4.6, 2.7],
    [10.35, 5.5, 2.7],
    [10.35, 5.5, -2.7],
    [10.35, 4.6, -2.7],
    [10.35, 4.6, -9.6],
  ]);
  kit.pipe('paint', YELLOW, 0.07, [
    [10.35, 4.3, 9.6],
    [10.35, 4.3, 2.9],
    [10.35, 5.25, 2.9],
    [10.35, 5.25, -2.9],
    [10.35, 4.3, -2.9],
    [10.35, 4.3, -9.6],
  ]);
  kit.pipe('steel', STEEL, 0.11, [
    [-9.4, 4.4, -9.6],
    [-3.4, 4.4, -9.6],
    [-3.4, 6.6, -9.6],
  ]);
  kit.pipe('steel', STEEL, 0.11, [
    [9.4, 4.4, -9.6],
    [3.4, 4.4, -9.6],
    [3.4, 6.6, -9.6],
  ]);

  reactor(kit);

  // Portal frames of the two corridors and the ramp.
  for (const [x, z, turn, w, h] of [
    [-11, 0, Math.PI / 2, 4, 3.4],
    [11, 0, Math.PI / 2, 4, 3.4],
    [0, 10, 0, 4.4, 3.2],
  ] as const) {
    kit.at([x, 0, z], turn, () => {
      for (const s of [-1, 1]) {
        kit.box('paint', '#5b616b', [0.4, h + 0.35, 0.9], [s * (w / 2 + 0.05), (h + 0.35) / 2, 0], {
          bevel: 0.06,
          solid: true,
        });
        kit.box('hazard', '#ffffff', [0.41, 1, 0.91], [s * (w / 2 + 0.05), 0.75, 0], {
          bevel: 0.06,
        });
      }
      kit.box('paint', '#5b616b', [w + 0.5, 0.5, 0.9], [0, h + 0.2, 0], { bevel: 0.06 });
    });
  }

  // Exit portal: heavier than everything else in the room.
  kit.at([0, 0, -10], 0, () => {
    const w = EXIT_DOOR.width;
    const h = EXIT_DOOR.height;
    for (const s of [-1, 1]) {
      kit.box('paint', '#565c66', [0.75, h + 0.6, 1.15], [s * (w / 2 + 0.36), (h + 0.6) / 2, 0.1], {
        bevel: 0.1,
        solid: true,
      });
      kit.box('hazard', '#ffffff', [0.77, 1.5, 1.17], [s * (w / 2 + 0.36), 1.1, 0.1], {
        bevel: 0.1,
      });
      kit.cylinder('steel', STEEL, 0.09, 2.6, [s * (w / 2 + 0.42), 2.3, 0.78]);
      kit.box('paint', BLACK, [0.42, 0.34, 0.3], [s * 3.6, 4.05, 0.28], { bevel: 0.05 });
    }
    kit.box('paint', '#565c66', [w + 1.5, 0.85, 1.15], [0, h + 0.4, 0.1], { bevel: 0.1 });
    kit.box('hazard', '#ffffff', [w - 0.1, 0.02, 1.3], [0, 0.006, 1.1], { bevel: 0 });
  });

  // Floor markings: a hazard ring around the core and lanes to every department.
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    kit.box(
      'hazard',
      '#ffffff',
      [1.02, 0.012, 0.32],
      [Math.sin(a) * 3.95, 0.004, Math.cos(a) * 3.95],
      { rotation: [0, a, 0], bevel: 0 },
    );
  }
  for (const s of [-1, 1]) {
    kit.box('dark', '#b98a1f', [6.2, 0.008, 0.1], [7.6, 0.003, s * 1.5], { bevel: 0 });
    kit.box('dark', '#b98a1f', [6.2, 0.008, 0.1], [-7.6, 0.003, s * 1.5], { bevel: 0 });
    kit.box('dark', '#b98a1f', [0.1, 0.008, 5.4], [s * 1.5, 0.003, 7.2], { bevel: 0 });
    kit.box('dark', '#4c9a66', [0.1, 0.008, 4.6], [s * 1.5, 0.003, -6.4], { bevel: 0 });
  }
  for (const [x, z] of [
    [-6.5, -6.5],
    [6.5, 6.8],
    [6.5, -7],
  ] as const) {
    kit.box('tread', IRON, [1.3, 0.015, 1.3], [x, 0.005, z]);
  }

  // West wall, by the spawn: bench, extinguisher, lockers.
  kit.at([-10.2, 0, 6], Math.PI / 2, () => {
    kit.box('paint', ORANGE, [4.6, 0.11, 0.6], [-0.6, 0.52, 0.1], { bevel: 0.03, solid: true });
    kit.box('paint', ORANGE, [4.6, 0.4, 0.08], [-0.6, 0.86, -0.26], { bevel: 0.03 });
    for (const x of [-2.5, -0.6, 1.3]) kit.box('steel', IRON, [0.12, 0.5, 0.5], [x, 0.25, 0.1]);
    kit.solid([4.6, 0.6, 0.6], [-0.6, 0.3, 0.1]);
    for (let i = 0; i < 3; i++)
      cabinet(kit, i === 1 ? '#5f6d84' : NAVY, 0.6, 1.95, 0.5, -3.3 - 0.62 * i + 0.4, 0.05);
  });
  // East side: electrical cabinets, orange like the reference.
  kit.at([10.45, 0, -5.6], -Math.PI / 2, () => {
    cabinet(kit, ORANGE, 1.15, 2.05, 0.7, 0, 0);
    cabinet(kit, '#7b828d', 1.0, 2.05, 0.7, 1.12, 0);
    cabinet(kit, ORANGE, 0.8, 1.5, 0.6, -1.35, 0);
    kit.pipe('steel', STEEL, 0.05, [
      [0, 2.1, 0],
      [0, 4.3, 0],
    ]);
    kit.pipe('steel', STEEL, 0.05, [
      [1.1, 2.1, 0],
      [1.1, 4.3, 0],
    ]);
  });
  kit.at([10.5, 0, 5.2], -Math.PI / 2, () => {
    cabinet(kit, '#7b828d', 1.2, 1.75, 0.6, -1.2, 0);
    for (let i = 0; i < 4; i++) {
      kit.cylinder(
        'paint',
        i % 2 ? '#3f6f5c' : '#8a8f99',
        0.14,
        1.35,
        [0.1 + i * 0.32, 0.72, 0.02],
        { sides: 14 },
      );
      kit.cylinder('steel', STEEL, 0.05, 0.16, [0.1 + i * 0.32, 1.48, 0.02], {
        sides: 8,
        topRadius: 0.04,
      });
    }
    kit.box('steel', IRON, [1.5, 0.06, 0.4], [0.6, 0.95, 0.06]);
    kit.solid([1.5, 1.5, 0.4], [0.6, 0.75, 0]);
  });
  // South-east: stacked supplies. The top of the low crate is a fuse spot.
  crate(kit, '#7a4a22', 1.2, 8.9, 0, 7.6, 0.08);
  crate(kit, NAVY, 1.1, 7.35, 0, 8.7, -0.2);
  crate(kit, ORANGE, 0.8, 7.4, 0.88, 8.75, 0.25);
  crate(kit, '#5d646f', 1.0, 9.9, 0, 8.95, 0.1);
  barrel(kit, YELLOW, 6.0, 0, 9.1);
  barrel(kit, '#7d2a22', 5.3, 0, 9.3);
  // North corners.
  crate(kit, '#5d646f', 1.25, -9.6, 0, -8.5, 0.12);
  crate(kit, ORANGE, 0.9, -9.5, 1.0, -8.6, -0.2);
  crate(kit, NAVY, 1.0, -8.1, 0, -9.0, 0.3);
  barrel(kit, YELLOW, -6.9, 0, -9.2);
  barrel(kit, YELLOW, -6.3, 0, -8.75);
  shelf(kit, 2.2, 7.4, 0, -9.35, 0, 3);
}

/** The reactor core: the landmark every corridor leads to. */
function reactor(kit: Kit) {
  const s = 12;
  kit.cylinder('tread', '#7c828c', 3.35, 0.16, [0, 0.08, 0], { sides: s * 2 });
  kit.cylinder('paint', IRON, 2.75, 0.62, [0, 0.46, 0], { sides: s });
  kit.cylinder('paint', '#7f8793', 2.2, 1.7, [0, 1.6, 0], { sides: s });
  kit.cylinder('steel', STEEL, 2.42, 0.16, [0, 2.5, 0], { sides: s });
  kit.cylinder('paint', '#626975', 1.95, 1.3, [0, 3.2, 0], { sides: s });
  kit.cylinder('steel', STEEL, 2.42, 0.16, [0, 3.92, 0], { sides: s });
  kit.cylinder('paint', '#7f8793', 2.2, 0.95, [0, 4.48, 0], { sides: s });
  kit.cylinder('paint', IRON, 2.9, 0.28, [0, 5.08, 0], { sides: s });
  kit.cylinder('paint', IRON, 2.5, 1.8, [0, 6.1, 0], { sides: s, topRadius: 3 });
  kit.solid([4.5, 7, 4.5], [0, 3.5, 0]);
  kit.solid([4.5, 7, 4.5], [0, 3.5, 0], [0, Math.PI / 4, 0]);
  for (let i = 0; i < s; i++) {
    const a = ((i + 0.5) / s) * Math.PI * 2;
    kit.at([0, 0, 0], a, () => {
      kit.box('steel', IRON, [0.16, 4.3, 0.24], [0.57, 2.9, 2.2], { bevel: 0.03 });
      kit.box('paint', '#8b939f', [0.74, 1.05, 0.1], [0, 1.62, 2.16], { bevel: 0.04 });
      kit.box('steel', IRON, [0.4, 0.06, 0.05], [0, 1.95, 2.23]);
      if (i % 3 === 0)
        kit.pipe('paint', '#93332b', 0.085, [
          [-0.3, 0.7, 2.45],
          [-0.3, 4.9, 2.45],
        ]);
      if (i % 3 === 1) {
        // Operator desks around the base.
        kit.box('paint', '#59606b', [1.15, 0.85, 0.5], [0, 0.95, 2.6], { bevel: 0.05 });
        kit.box('paint', '#737b88', [1.2, 0.07, 0.62], [0, 1.42, 2.68], {
          rotation: [0.42, 0, 0],
          bevel: 0.02,
        });
      }
    });
  }
}

function eastCorridor(kit: Kit) {
  const r = ROOMS.east;
  slab(kit, 'floor', '#a0a3a9', 'east', -0.2, 0.4);
  slab(kit, 'wall', CEILING, 'east', r.ceiling + 0.2, 0.4);
  wall(kit, 'x', r.minZ, r.minX, r.maxX, 0, r.ceiling);
  wall(kit, 'x', r.maxZ, r.minX, r.maxX, 0, r.ceiling);
  for (const side of ['north', 'south'] as const)
    onWall(kit, 'east', side, (l) =>
      dress(kit, l, 0, r.ceiling, { every: 2.67, stripe: '#b5781b' }),
    );
  for (const x of [12.6, 15, 17.4]) beam(kit, 'z', 4, [x, 3.2, 0], IRON, 0.7);
  kit.pipe('paint', YELLOW, 0.11, [
    [11.3, 2.85, 1.55],
    [18.7, 2.85, 1.55],
  ]);
  kit.pipe('steel', STEEL, 0.08, [
    [11.3, 2.55, 1.7],
    [18.7, 2.55, 1.7],
  ]);
  kit.pipe('paint', '#93332b', 0.09, [
    [11.3, 2.8, -1.65],
    [16.4, 2.8, -1.65],
    [16.4, 0.2, -1.65],
  ]);
  cableTray(kit, 'x', 7.4, [15, 3.0, -0.9]);
  kit.at([13.9, 0, -1.72], 0, () => cabinet(kit, ORANGE, 0.8, 1.7, 0.42, 0, 0));
  barrel(kit, '#7d2a22', 12.2, 0, 1.55);
}

function generatorRoom(kit: Kit) {
  const r = ROOMS.generator;
  slab(kit, 'floor', '#a39f98', 'generator', -0.2, 0.4);
  slab(kit, 'wall', CEILING, 'generator', r.ceiling + 0.2, 0.4);
  const d = DOORS.generator;
  wall(kit, 'z', r.minX, r.minZ, r.maxZ, 0, r.ceiling, [{ at: 0, width: d.width, top: d.height }]);
  wall(kit, 'z', r.maxX, r.minZ, r.maxZ, 0, r.ceiling);
  wall(kit, 'x', r.minZ, r.minX, r.maxX, 0, r.ceiling);
  wall(kit, 'x', r.maxZ, r.minX, r.maxX, 0, r.ceiling);
  doorFrame(kit, d, '#a8741b');
  const stripe = '#b5781b';
  onWall(kit, 'generator', 'north', (l) => dress(kit, l, 0, r.ceiling, { every: 4, stripe }));
  onWall(kit, 'generator', 'south', (l) => dress(kit, l, 0, r.ceiling, { every: 4, stripe }));
  onWall(kit, 'generator', 'west', (l) =>
    dress(kit, l, 0, r.ceiling, { every: 5.3, skip: [[-1.9, 1.9]], stripe }),
  );
  onWall(kit, 'generator', 'east', (l) => dress(kit, l, 0, r.ceiling, { every: 5.3, stripe }));

  for (const x of [21, 24.6, 28.2, 31.8]) beam(kit, 'z', 15.6, [x, 5.3, 0]);
  for (const z of [-7.55, 7.55]) beam(kit, 'x', 15.6, [27, 4.2, z], '#5b616b');
  duct(kit, 'x', 15.4, 0.85, [27, 4.75, 3.1], '#7d838d');
  duct(kit, 'z', 6, 0.7, [22.4, 4.5, 5], '#7d838d');
  cableTray(kit, 'x', 15.2, [27, 4.85, -0.6]);
  // Big yellow fuel and coolant lines, like the reference.
  kit.pipe('paint', YELLOW, 0.2, [
    [19.6, 4.1, -7.2],
    [34.4, 4.1, -7.2],
  ]);
  kit.pipe('paint', YELLOW, 0.13, [
    [19.6, 3.65, -7.35],
    [34.4, 3.65, -7.35],
  ]);
  kit.pipe('steel', STEEL, 0.1, [
    [19.6, 3.3, -7.4],
    [34.4, 3.3, -7.4],
  ]);
  kit.pipe('paint', YELLOW, 0.17, [
    [23.2, 4.1, -7.2],
    [23.2, 4.1, -4.4],
    [23.2, 2.9, -4.4],
  ]);
  kit.pipe('paint', '#93332b', 0.12, [
    [34.5, 0.3, 5.4],
    [34.5, 3.9, 5.4],
    [30, 3.9, 7.4],
    [20, 3.9, 7.4],
  ]);
  kit.pipe('steel', STEEL, 0.07, [
    [34.55, 0.3, 4.6],
    [34.55, 5, 4.6],
  ]);

  generatorBody(kit);

  // Supplies and secondary machines along the south wall.
  kit.at([27, 0, 7.35], Math.PI, () => {
    cabinet(kit, '#7b828d', 1.1, 2, 0.6, 5.6, 0);
    cabinet(kit, ORANGE, 1.1, 2, 0.6, 4.4, 0);
    cabinet(kit, '#7b828d', 1.1, 1.6, 0.6, 3.2, 0);
    // Workbench.
    kit.box('steel', STEEL, [2.6, 0.07, 0.75], [-0.4, 0.93, 0.05], { solid: true });
    for (const x of [-1.6, 0.8]) kit.box('paint', NAVY, [0.09, 0.9, 0.65], [x, 0.45, 0.05]);
    kit.solid([2.6, 0.95, 0.75], [-0.4, 0.47, 0.05]);
    kit.box('paint', RED_PAINT, [0.5, 0.22, 0.28], [-1.1, 1.08, 0]);
    kit.box('paint', IRON, [0.32, 0.26, 0.24], [0.45, 1.1, 0]);
    kit.box('paint', '#3d4654', [2.6, 1, 0.05], [-0.4, 1.75, -0.12]);
    for (let i = 0; i < 6; i++)
      kit.box('steel', STEEL, [0.05, 0.3 + (i % 3) * 0.1, 0.03], [-1.4 + i * 0.38, 1.8, -0.08]);
  });
  barrel(kit, YELLOW, 20.0, 0, 6.9);
  barrel(kit, YELLOW, 20.7, 0, 7.2);
  barrel(kit, '#7d2a22', 20.1, 0, 6.15);
  crate(kit, '#7a4a22', 1.1, 33.9, 0, 6.9, 0.1);
  crate(kit, NAVY, 0.8, 33.95, 0.88, 6.9, -0.15);
  // Transformer behind the control panels.
  kit.box('paint', '#6d747f', [1.3, 2.1, 1.7], [33.9, 1.05, -6.7], { bevel: 0.06, solid: true });
  for (let i = 0; i < 7; i++)
    kit.box('steel', STEEL, [1.36, 1.5, 0.05], [33.9, 1.1, -7.4 + i * 0.23]);
  for (const o of [-0.35, 0.35])
    kit.cylinder('paint', CREAM, 0.1, 0.45, [33.9 + o, 2.3, -6.7], { topRadius: 0.05, sides: 10 });
}

/** The static half of the generator. Rotating parts live in Generator.tsx. */
function generatorBody(kit: Kit) {
  kit.at([26.4, 0, -4.1], 0, () => {
    // Skid.
    kit.box('paint', IRON, [9.6, 0.32, 3.1], [0, 0.16, 0], { bevel: 0.05, solid: true });
    for (const z of [-1.62, 1.62])
      kit.box('hazard', '#ffffff', [9.6, 0.2, 0.06], [0, 0.2, z], { bevel: 0.01 });
    // Main barrel: octagonal-ish shell with ribs.
    kit.cylinder('paint', YELLOW, 1.28, 3.9, [1.3, 1.78, 0], { axis: 'x', sides: 20 });
    for (let i = 0; i < 10; i++) {
      kit.cylinder(
        'paint',
        i % 3 === 0 ? '#c98f10' : YELLOW,
        i % 3 === 0 ? 1.43 : 1.36,
        0.11,
        [-0.5 + i * 0.4, 1.78, 0],
        { axis: 'x', sides: 20 },
      );
    }
    kit.cylinder('steel', IRON, 1.05, 0.4, [3.4, 1.78, 0], { axis: 'x', sides: 20 });
    kit.cylinder('paint', YELLOW, 0.86, 0.7, [3.9, 1.78, 0], { axis: 'x', sides: 20 });
    for (const x of [-0.2, 2.8])
      kit.box('paint', '#c98f10', [0.5, 1, 2.3], [x, 0.75, 0], { bevel: 0.06 });
    // Engine block.
    kit.box('paint', YELLOW, [2.9, 1.7, 1.9], [-2.4, 1.2, 0], { bevel: 0.12 });
    kit.box('paint', '#c98f10', [2.5, 0.5, 1.4], [-2.4, 2.25, 0], { bevel: 0.1 });
    for (let i = 0; i < 6; i++) {
      kit.box('steel', STEEL, [0.26, 0.28, 0.5], [-3.4 + i * 0.4, 2.56, 0], { bevel: 0.05 });
      kit.cylinder('steel', IRON, 0.05, 0.5, [-3.4 + i * 0.4, 2.3, 0.85], { axis: 'y', sides: 8 });
    }
    kit.pipe('steel', '#7e6a55', 0.13, [
      [-3.5, 2.7, -0.7],
      [-1.2, 2.7, -0.7],
      [-1.2, 4.9, -0.7],
    ]);
    for (let i = 0; i < 6; i++)
      kit.box('dark', BLACK, [0.34, 0.9, 0.03], [-3.45 + i * 0.42, 1.25, 0.955], { bevel: 0.01 });
    // Radiator with fan guard (the fan spins in Generator.tsx).
    kit.box('paint', '#c98f10', [0.5, 2.5, 2.5], [-4.35, 1.45, 0], { bevel: 0.08 });
    kit.ring('steel', IRON, 0.98, 0.05, [-4.66, 1.5, 0], [0, Math.PI / 2, 0]);
    kit.ring('steel', IRON, 0.6, 0.025, [-4.66, 1.5, 0], [0, Math.PI / 2, 0]);
    // Junction box, gauges and conduit to the control panels.
    kit.box('paint', '#7b828d', [1.1, 0.75, 0.6], [1.3, 3.35, 0], { bevel: 0.05 });
    kit.pipe('steel', STEEL, 0.07, [
      [1.3, 3.7, 0],
      [1.3, 4.6, 0],
      [7.9, 4.6, 0],
      [7.9, 4.6, 3.4],
      [7.9, 2.5, 3.4],
    ]);
    kit.box('paint', '#7b828d', [0.95, 0.7, 0.2], [-0.95, 1.75, 1.42], { bevel: 0.04 });
    for (const [x, y] of [
      [-1.2, 1.85],
      [-0.95, 1.85],
      [-0.7, 1.85],
    ] as const)
      kit.cylinder('steel', STEEL, 0.095, 0.05, [x, y, 1.54], { axis: 'z', sides: 14 });
    kit.solid([9.4, 3, 2.9], [-0.1, 1.5, 0]);
  });

  // Control panels on the east wall, facing the door.
  kit.at([34.35, 0, 0.7], -Math.PI / 2, () => {
    // Fuse cabinet (open: Generator.tsx puts the socket inside).
    kit.box('paint', '#8c939e', [0.95, 2.05, 0.5], [-1.45, 1.1, -0.04], {
      bevel: 0.04,
      solid: true,
    });
    kit.box('dark', BLACK, [0.7, 0.8, 0.03], [-1.45, 1.45, 0.215], { bevel: 0.01 });
    kit.box('paint', '#9aa1ab', [0.06, 0.92, 0.72], [-1.9, 1.45, 0.52], {
      bevel: 0.012,
      rotation: [0, -0.35, 0],
    });
    // Main switchboard.
    kit.box('paint', '#949ba6', [2.35, 2.15, 0.55], [0.72, 1.16, -0.02], {
      bevel: 0.05,
      solid: true,
    });
    kit.box('dark', '#23272e', [2.1, 1.02, 0.03], [0.66, 1.38, 0.265], { bevel: 0.01 });
    kit.box('paint', '#6f7681', [2.35, 0.12, 0.62], [0.72, 2.26, 0], { bevel: 0.03 });
    for (let i = 0; i < 6; i++)
      kit.box('dark', BLACK, [0.8, 0.02, 0.012], [0.72, 0.28 + i * 0.055, 0.262], { bevel: 0 });
    // Side cabinet.
    kit.box('paint', '#7b828d', [0.95, 1.85, 0.5], [2.45, 1.0, -0.04], {
      bevel: 0.04,
      solid: true,
    });
    kit.box('paint', '#8a919c', [0.8, 1.6, 0.04], [2.45, 1.02, 0.22], { bevel: 0.015 });
    kit.box('steel', STEEL, [0.04, 0.2, 0.05], [2.14, 1.05, 0.26]);
    kit.box('tread', IRON, [4.8, 0.05, 1.3], [0.4, 0.02, 0.95]);
  });
}

function westCorridor(kit: Kit) {
  const r = ROOMS.west;
  slab(kit, 'floor', '#a0a3a9', 'west', -0.2, 0.4);
  slab(kit, 'wall', CEILING, 'west', r.ceiling + 0.2, 0.4);
  wall(kit, 'x', r.minZ, r.minX, r.maxX, 0, r.ceiling);
  wall(kit, 'x', r.maxZ, r.minX, r.maxX, 0, r.ceiling);
  onWall(kit, 'west', 'north', (l) =>
    dress(kit, l, 0, r.ceiling, { every: 2.67, stripe: RED_PAINT, skip: [[-1.1, 0.8]] }),
  );
  onWall(kit, 'west', 'south', (l) =>
    dress(kit, l, 0, r.ceiling, { every: 2.67, stripe: RED_PAINT, skip: [[-3.2, -0.4]] }),
  );
  for (const x of [-12.6, -15, -17.4]) beam(kit, 'z', 4, [x, 3.2, 0], IRON, 0.7);
  kit.pipe('paint', '#93332b', 0.13, [
    [-11.3, 2.85, -1.55],
    [-18.7, 2.85, -1.55],
  ]);
  kit.pipe('paint', '#93332b', 0.08, [
    [-11.3, 2.6, 1.7],
    [-18.7, 2.6, 1.7],
  ]);
  kit.pipe('steel', STEEL, 0.08, [
    [-11.3, 2.85, 1.6],
    [-18.7, 2.85, 1.6],
  ]);
  cableTray(kit, 'x', 7.4, [-15, 3.0, 0.7]);
  // Tool shelf: its clear middle shelf is a fuse spot.
  shelf(kit, 1.7, FUSE_SPOTS[1]!.x, 0, 1.68, Math.PI, 12);
  kit.at([-17.4, 0, 1.7], Math.PI, () => cabinet(kit, ORANGE, 0.8, 1.7, 0.42, 0, 0));
  // Notice board.
  kit.box('paint', '#5a4632', [1.5, 1.05, 0.05], [-15.2, 1.6, -1.97], { bevel: 0.015 });
}

function controlRoom(kit: Kit) {
  const r = ROOMS.control;
  slab(kit, 'floor', '#8d939d', 'control', -0.2, 0.4);
  slab(kit, 'wall', CEILING, 'control', r.ceiling + 0.2, 0.4);
  const d = DOORS.control;
  wall(kit, 'z', r.maxX, r.minZ, r.maxZ, 0, r.ceiling, [{ at: 0, width: d.width, top: d.height }]);
  wall(kit, 'z', r.minX, r.minZ, r.maxZ, 0, r.ceiling);
  wall(kit, 'x', r.minZ, r.minX, r.maxX, 0, r.ceiling);
  wall(kit, 'x', r.maxZ, r.minX, r.maxX, 0, r.ceiling);
  doorFrame(kit, d, '#3e5677');
  const stripe = '#38567f';
  onWall(kit, 'control', 'north', (l) =>
    dress(kit, l, 0, r.ceiling, { every: 4, stripe, skip: [[-0.6, 1.6]] }),
  );
  onWall(kit, 'control', 'south', (l) => dress(kit, l, 0, r.ceiling, { every: 4, stripe }));
  onWall(kit, 'control', 'east', (l) =>
    dress(kit, l, 0, r.ceiling, { every: 6, stripe, skip: [[-0.9, 2.9]] }),
  );
  for (const x of [-21.5, -24.5, -27.5]) beam(kit, 'z', 11.6, [x, 3.6, -1], IRON, 0.75);
  duct(kit, 'z', 11.4, 0.55, [-19.9, 3.35, -1], '#6d737d');
  cableTray(kit, 'z', 11.4, [-29.2, 3.35, -1]);
  kit.pipe('steel', STEEL, 0.07, [
    [-19.4, 3.0, 4.6],
    [-30.6, 3.0, 4.6],
  ]);

  // Main console: a desk along the west wall under the monitor wall (screens: Screens.tsx).
  kit.at([-30.25, 0, -1], Math.PI / 2, () => {
    kit.box('paint', '#434b58', [9.4, 0.8, 0.95], [0, 0.46, 0.25], { bevel: 0.05, solid: true });
    kit.box('paint', '#626b79', [9.6, 0.07, 1.15], [0, 0.93, 0.3], {
      bevel: 0.025,
      rotation: [0.12, 0, 0],
    });
    kit.box('dark', BLACK, [9.4, 0.1, 0.7], [0, 0.05, 0.2]);
    kit.box('paint', '#343b46', [9.8, 1.95, 0.16], [0, 2.15, -0.38], { bevel: 0.03 });
    for (const x of [-4.1, -2.05, 0, 2.05, 4.1])
      kit.box('steel', IRON, [0.09, 1.95, 0.2], [x - 1.02 + (x > 3 ? 0 : 0), 2.15, -0.34]);
    // The evacuation override: raised, striped pedestal in the middle.
    kit.box('hazard', '#ffffff', [0.9, 0.14, 0.62], [0, 0.99, 0.62], { bevel: 0.03 });
    kit.box('paint', '#2b3038', [0.74, 0.1, 0.48], [0, 1.09, 0.62], { bevel: 0.03 });
  });
  // Second row of desks.
  for (const z of [-4.2, 1.7]) {
    kit.at([-25.6, 0, z], Math.PI / 2, () => {
      kit.box('paint', '#59616e', [2.5, 0.07, 0.95], [0, 0.78, 0], { bevel: 0.02 });
      for (const x of [-1.1, 1.1]) kit.box('paint', '#3a414d', [0.12, 0.76, 0.85], [x, 0.38, 0]);
      kit.solid([2.5, 0.85, 0.95], [0, 0.42, 0]);
      for (const x of [-0.6, 0.6]) {
        kit.box('dark', '#1f232a', [0.78, 0.5, 0.05], [x, 1.2, -0.24], { bevel: 0.015 });
        kit.box('dark', '#1f232a', [0.08, 0.2, 0.06], [x, 0.9, -0.24]);
        kit.box('dark', '#2a2f37', [0.55, 0.025, 0.2], [x, 0.83, 0.15], { bevel: 0.006 });
      }
    });
    chair(kit, -24.5, z + 0.3, 1.9);
  }
  chair(kit, -28.5, -3.6, 1.2);
  // Pushed in against the console: the way to the fuse shelf runs behind it.
  chair(kit, -29.15, 1.5, 2.1);
  // Server racks and the shelf with a fuse spot.
  kit.at([-22.4, 0, 4.4], Math.PI, () => {
    for (let i = 0; i < 3; i++) {
      kit.box('paint', '#2d333d', [0.74, 2.2, 0.75], [-0.8 + i * 0.8, 1.1, 0], {
        bevel: 0.03,
        solid: true,
      });
      for (let k = 0; k < 9; k++)
        kit.box('dark', '#15181c', [0.62, 0.17, 0.02], [-0.8 + i * 0.8, 0.25 + k * 0.22, 0.38], {
          bevel: 0.005,
        });
    }
  });
  shelf(kit, 1.7, FUSE_SPOTS[2]!.x, 0, 4.42, Math.PI, 21);
  kit.at([-20.3, 0, -6.45], 0, () => {
    cabinet(kit, NAVY, 0.62, 1.95, 0.5, 0, 0);
    cabinet(kit, '#5f6d84', 0.62, 1.95, 0.5, -0.66, 0);
  });
  // Notice board over a low cabinet.
  kit.box('paint', '#5a4632', [1.7, 1.1, 0.05], [-24.5, 1.55, -6.77], { bevel: 0.015 });
  kit.at([-27.4, 0, -6.4], 0, () => cabinet(kit, '#7b828d', 1.6, 1.0, 0.55, 0, 0));
}

function chair(kit: Kit, x: number, z: number, turn: number) {
  kit.at([x, 0, z], turn, () => {
    kit.box('dark', '#262c36', [0.52, 0.09, 0.5], [0, 0.5, 0], { bevel: 0.03 });
    kit.box('dark', '#262c36', [0.5, 0.62, 0.08], [0, 0.88, -0.25], {
      bevel: 0.03,
      rotation: [-0.12, 0, 0],
    });
    kit.cylinder('steel', IRON, 0.035, 0.38, [0, 0.28, 0], { sides: 8 });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      kit.box('steel', IRON, [0.05, 0.04, 0.3], [Math.sin(a) * 0.15, 0.07, Math.cos(a) * 0.15], {
        rotation: [0, a, 0],
      });
    }
    kit.solid([0.5, 1.1, 0.5], [0, 0.55, 0]);
  });
}

function southCorridor(kit: Kit) {
  const r = ROOMS.south;
  const length = RAMP.endZ - RAMP.startZ;
  const angle = Math.atan2(-LOWER_FLOOR, length);
  const run = Math.hypot(length, LOWER_FLOOR);
  const w = r.maxX - r.minX + T;
  kit.box(
    'floor',
    '#a0a3a9',
    [w, 0.4, RAMP.startZ - r.minZ],
    [0, -0.2, (r.minZ + RAMP.startZ) / 2],
    { bevel: 0.004, solid: true },
  );
  kit.box(
    'tread',
    '#969ca6',
    [w, 0.4, run + 0.02],
    [
      0,
      LOWER_FLOOR / 2 - 0.2 * Math.cos(angle),
      (RAMP.startZ + RAMP.endZ) / 2 - 0.2 * Math.sin(angle),
    ],
    { rotation: [angle, 0, 0], bevel: 0.004, solid: true },
  );
  kit.box(
    'floor',
    '#8f959e',
    [w, 0.4, r.maxZ - RAMP.endZ + 0.1],
    [0, LOWER_FLOOR - 0.2, (RAMP.endZ + r.maxZ) / 2],
    { bevel: 0.004, solid: true },
  );
  kit.box('wall', CEILING, [w, 0.4, r.maxZ - r.minZ], [0, r.ceiling + 0.2, 16], { bevel: 0.004 });
  wall(kit, 'z', r.minX, r.minZ, r.maxZ, LOWER_FLOOR - 0.4, r.ceiling);
  wall(kit, 'z', r.maxX, r.minZ, r.maxZ, LOWER_FLOOR - 0.4, r.ceiling);
  for (const s of [-1, 1]) {
    const x = s * 2.02;
    // Handrail that follows the ramp.
    const rail = (y: number): Vec[] => [
      [x, y, 10.6],
      [x, y, RAMP.startZ],
      [x, y + LOWER_FLOOR, RAMP.endZ],
      [x, y + LOWER_FLOOR, 21.6],
    ];
    kit.pipe('paint', YELLOW, 0.035, rail(1.0), false);
    kit.pipe('paint', YELLOW, 0.028, rail(0.55), false);
    for (let z = 10.6; z <= 21.7; z += 1.83) {
      const f =
        z <= RAMP.startZ
          ? 0
          : z >= RAMP.endZ
            ? LOWER_FLOOR
            : (LOWER_FLOOR * (z - RAMP.startZ)) / length;
      kit.box('paint', YELLOW, [0.05, 1.02, 0.05], [x, f + 0.5, z]);
    }
    for (const z of [12.9, 16.4, 19.9])
      kit.box(
        'wall',
        CONCRETE_DARK,
        [0.26, r.ceiling - LOWER_FLOOR, 0.5],
        [s * 2.1, (r.ceiling + LOWER_FLOOR) / 2, z],
        { bevel: 0.04 },
      );
  }
  for (const z of [11.4, 14.6, 17.8, 21]) beam(kit, 'x', 4.6, [0, 3.0, z], IRON, 0.7);
  kit.pipe('paint', '#3f6a8c', 0.17, [
    [-1.5, 2.6, 10.2],
    [-1.5, 2.6, 21.8],
  ]);
  kit.pipe('paint', '#3f6a8c', 0.1, [
    [-1.05, 2.72, 10.2],
    [-1.05, 2.72, 21.8],
  ]);
  kit.pipe('steel', STEEL, 0.07, [
    [1.7, 2.6, 10.2],
    [1.7, 2.6, 21.8],
  ]);
  kit.solid([0.15, 4, 11.4], [-2.08, 0, 16]);
  kit.solid([0.15, 4, 11.4], [2.08, 0, 16]);
}

function pumpRoom(kit: Kit) {
  const r = ROOMS.pump;
  const F = LOWER_FLOOR;
  slab(kit, 'floor', '#7f8892', 'pump', F - 0.2, 0.4);
  slab(kit, 'wall', CEILING, 'pump', r.ceiling + 0.2, 0.4);
  const d = DOORS.pump;
  wall(
    kit,
    'x',
    r.minZ,
    r.minX,
    r.maxX,
    F - 0.4,
    r.ceiling,
    [{ at: 0, width: d.width, top: F + d.height }],
    '#8b949f',
  );
  kit.box('wall', '#8b949f', [d.width + 0.3, 0.4, T], [0, F - 0.2, r.minZ], { bevel: 0.004 });
  wall(kit, 'x', r.maxZ, r.minX, r.maxX, F - 0.4, r.ceiling, [], '#8b949f');
  wall(kit, 'z', r.minX, r.minZ, r.maxZ, F - 0.4, r.ceiling, [], '#8b949f');
  wall(kit, 'z', r.maxX, r.minZ, r.maxZ, F - 0.4, r.ceiling, [], '#8b949f');
  doorFrame(kit, d, '#2f5a73');
  const stripe = '#2f6076';
  onWall(kit, 'pump', 'north', (l) =>
    dress(kit, l, F, r.ceiling, {
      every: 4.5,
      stripe,
      skip: [
        [-1.9, 1.9],
        [4.3, 6.2],
      ],
    }),
  );
  onWall(kit, 'pump', 'south', (l) => dress(kit, l, F, r.ceiling, { every: 4.5, stripe }));
  onWall(kit, 'pump', 'west', (l) => dress(kit, l, F, r.ceiling, { every: 5.3, stripe }));
  onWall(kit, 'pump', 'east', (l) => dress(kit, l, F, r.ceiling, { every: 5.3, stripe }));
  for (const z of [24.5, 28.3, 32.1, 35.9]) beam(kit, 'x', 17.6, [0, 3.5, z]);
  for (const x of [-4.6, 4.6]) {
    kit.box('wall', '#79828d', [0.75, r.ceiling - F, 0.75], [x, (r.ceiling + F) / 2, 28.3], {
      bevel: 0.08,
      solid: true,
    });
    kit.box('hazard', '#ffffff', [0.77, 1.1, 0.77], [x, F + 0.75, 28.3], { bevel: 0.08 });
  }
  kit.pipe('paint', '#3f6a8c', 0.24, [
    [-1.5, 2.6, 22.2],
    [-1.5, 2.6, 25.5],
    [-7.9, 2.6, 25.5],
    [-7.9, 2.6, 33],
    [-7.9, F + 0.5, 33],
  ]);
  kit.pipe('steel', STEEL, 0.1, [
    [-8.5, 2.2, 22.4],
    [-8.5, 2.2, 37.6],
  ]);
  kit.pipe('steel', STEEL, 0.1, [
    [8.5, 2.4, 22.4],
    [8.5, 2.4, 37.6],
  ]);
  cableTray(kit, 'z', 15, [6.9, 3.1, 30]);

  // The pump: two casings on a plinth. Rotor and lamps live in Pump.tsx.
  kit.at([0, F, 33.4], 0, () => {
    kit.box('wall', '#7a828c', [6.2, 0.4, 3], [0, 0.2, 0], { bevel: 0.06, solid: true });
    for (const s of [-1, 1])
      kit.box('hazard', '#ffffff', [6.2, 0.16, 0.05], [0, 0.3, s * 1.51], { bevel: 0.01 });
    for (const x of [-1.7, 1.7]) {
      kit.cylinder('paint', '#2f6f93', 0.95, 0.75, [x, 1.4, 0], { axis: 'z', sides: 22 });
      kit.cylinder('paint', '#285f7e', 1.1, 0.13, [x, 1.4, 0.36], { axis: 'z', sides: 22 });
      kit.cylinder('paint', '#285f7e', 1.1, 0.13, [x, 1.4, -0.36], { axis: 'z', sides: 22 });
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        kit.cylinder(
          'steel',
          STEEL,
          0.045,
          0.06,
          [x + Math.cos(a) * 0.98, 1.4 + Math.sin(a) * 0.98, 0.45],
          { axis: 'z', sides: 6 },
        );
      }
      kit.cylinder('paint', '#8a919c', 0.55, 1.1, [x, 1.4, -0.95], { axis: 'z', sides: 18 });
      for (let i = 0; i < 6; i++)
        kit.cylinder('paint', '#747b86', 0.6, 0.05, [x, 1.4, -0.55 - i * 0.16], {
          axis: 'z',
          sides: 18,
        });
      kit.box('paint', '#285f7e', [0.8, 0.6, 0.9], [x, 0.65, 0], { bevel: 0.06 });
      kit.pipe('paint', '#3f6a8c', 0.27, [
        [x, 2.2, 0],
        [x, 3.4, 0],
        [x, 4.6, 0],
        [x, 4.6, -4],
      ]);
    }
    kit.solid([5.6, 2.6, 2.2], [0, 1.3, -0.2]);
    kit.pipe('paint', '#3f6a8c', 0.22, [
      [-5.9, 0.75, 0.9],
      [-3.3, 0.75, 0.9],
      [-2.5, 0.75, 0.4],
    ]);
    kit.pipe('paint', '#3f6a8c', 0.22, [
      [2.5, 0.75, 0.4],
      [3.6, 0.75, 0.9],
      [3.6, -0.1, 0.9],
    ]);
  });
  // Valve stand (wheel: Pump.tsx).
  kit.at([-5.6, F, 33], 0, () => {
    kit.box('wall', '#7a828c', [1.1, 0.24, 1.1], [0, 0.12, 0], { bevel: 0.04 });
    kit.cylinder('paint', '#3f6a8c', 0.24, 1, [0, 0.7, 0.05], { sides: 14 });
    kit.cylinder('paint', '#285f7e', 0.36, 0.12, [0, 0.85, 0.05], { sides: 14 });
    kit.cylinder('steel', STEEL, 0.06, 0.36, [0, 1.35, -0.1], { axis: 'z', sides: 10 });
    kit.box('paint', '#285f7e', [0.36, 0.46, 0.34], [0, 1.32, 0.12], { bevel: 0.05 });
    kit.solid([0.8, 1.6, 0.6], [0, 0.8, 0.15]);
  });
  // Pump control panel, facing west so its operator sees the valve.
  kit.at([6.75, F, 33], -Math.PI / 2, () => {
    kit.box('paint', '#8c939e', [1.3, 1.95, 0.5], [0, 1.03, -0.05], { bevel: 0.04, solid: true });
    kit.box('dark', '#23272e', [1.08, 0.85, 0.03], [0, 1.42, 0.21], { bevel: 0.01 });
    kit.box('paint', '#6f7681', [1.36, 0.1, 0.6], [0, 2.02, 0], { bevel: 0.03 });
    kit.pipe('steel', STEEL, 0.05, [
      [0.3, 2.05, 0],
      [0.3, 4.9, 0],
    ]);
  });
  // Clutter; the crate by the door is a fuse spot.
  crate(kit, '#7a4a22', 1.2, FUSE_SPOTS[3]!.x, F, FUSE_SPOTS[3]!.z, 0.1);
  crate(kit, '#5d646f', 1.1, -7.9, F, 26.7, -0.12);
  barrel(kit, '#2f6f93', 7.9, F, 24);
  barrel(kit, '#2f6f93', 7.3, F, 23.4);
  barrel(kit, YELLOW, 8.1, F, 24.9);
  kit.at([8.45, F, 28.4], -Math.PI / 2, () => {
    cabinet(kit, '#3b6076', 1.1, 1.9, 0.5, 0, 0);
    cabinet(kit, '#7b828d', 0.8, 1.9, 0.5, 1.05, 0);
  });
  shelf(kit, 2.2, 0, F, 37.4, Math.PI, 30);
  kit.box('paint', '#5a4632', [1.4, 1.05, 0.05], [5.2, F + 1.6, 22.23], { bevel: 0.015 });
}

function exitBay(kit: Kit) {
  const r = ROOMS.exit;
  slab(kit, 'tread', '#9aa0aa', 'exit', -0.2, 0.4);
  slab(kit, 'paint', '#4a5059', 'exit', r.ceiling + 0.2, 0.4);
  wall(kit, 'x', r.minZ, r.minX, r.maxX, 0, r.ceiling, [], '#7d848f');
  wall(kit, 'z', r.minX, r.minZ, r.maxZ, 0, r.ceiling, [], '#7d848f');
  wall(kit, 'z', r.maxX, r.minZ, r.maxZ, 0, r.ceiling, [], '#7d848f');
  // Lift cage: ribs, kick plates and handrails.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++)
      kit.box(
        'paint',
        '#5d646f',
        [0.12, r.ceiling, 0.22],
        [s * 2.74, r.ceiling / 2, -15.6 + i * 1.02],
        { bevel: 0.03 },
      );
    kit.box('hazard', '#ffffff', [0.07, 0.4, 5.6], [s * 2.72, 0.25, -13]);
    kit.pipe(
      'paint',
      YELLOW,
      0.045,
      [
        [s * 2.6, 1.05, -15.6],
        [s * 2.6, 1.05, -10.8],
      ],
      false,
    );
  }
  for (let i = 0; i < 6; i++)
    kit.box('paint', '#5d646f', [0.22, r.ceiling, 0.12], [-2.5 + i, r.ceiling / 2, -15.74], {
      bevel: 0.03,
    });
  kit.pipe(
    'paint',
    YELLOW,
    0.045,
    [
      [-2.6, 1.05, -15.6],
      [2.6, 1.05, -15.6],
    ],
    false,
  );
  for (const z of [-11.6, -13.2, -14.8]) beam(kit, 'x', 5.6, [0, 4.05, z], IRON, 0.6);
}

/** Housings for every light fixture, so no light comes from nowhere. */
function housings(kit: Kit, room: RoomId) {
  for (const l of FIXTURES) {
    if (l.room !== room || !l.lens) continue;
    const [x, y, z] = l.position;
    const [w, h, d] = l.lens;
    if (l.aim) {
      kit.box('paint', BLACK, [w + 0.12, 0.09, d + 0.12], [x, y + h / 2 + 0.05, z], {
        bevel: 0.02,
      });
      const drop = ROOMS[room].ceiling - y;
      for (const s of w > 0.6 ? [-1, 1] : [0]) {
        kit.cylinder('steel', IRON, 0.018, drop, [x + s * w * 0.4, y + drop / 2, z], { sides: 6 });
      }
    } else {
      kit.at([x, y, z], l.turn ?? 0, () => {
        const back = -Math.sign((l.turn ? x : z) - (l.turn ? centre(room).x : centre(room).z));
        const s = l.turn ? -back : -back;
        kit.box('paint', BLACK, [w + 0.14, h + 0.12, d * 0.8], [0, 0, s * d * 0.55], {
          bevel: 0.03,
        });
        for (const o of [-1, 0, 1])
          kit.box('steel', IRON, [0.018, h + 0.08, d + 0.05], [o * w * 0.27, 0, 0], { bevel: 0 });
      });
    }
  }
}

function centre(room: RoomId) {
  const r = ROOMS[room];
  return { x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2 };
}

const BUILDERS: Record<RoomId, (kit: Kit) => void> = {
  hall,
  east: eastCorridor,
  generator: generatorRoom,
  west: westCorridor,
  control: controlRoom,
  south: southCorridor,
  pump: pumpRoom,
  exit: exitBay,
};

let cached: Building | null = null;

export function facilityBuilding(): Building {
  if (cached) return cached;
  const colliders: BoxCollider[] = [];
  const rooms = ROOM_IDS.map((id) => {
    const kit = new Kit();
    BUILDERS[id](kit);
    housings(kit, id);
    colliders.push(...kit.colliders);
    return { id, meshes: [...kit.build()] };
  });
  cached = { rooms, colliders };
  return cached;
}
