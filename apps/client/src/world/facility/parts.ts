import { ROOMS, type DoorSpec, type RoomId } from '@deadair/shared';
import type { Kit, Surface, Vec } from './kit';
import { seeded } from './textures';

/** What the rooms are made of: walls, frames, ducts, furniture. */

// Muted industrial colours; saturation comes from the lights.
export const CONCRETE = '#a2a6ad';
export const CONCRETE_DARK = '#6f747d';
export const CEILING = '#565b64';
export const STEEL = '#8b9099';
export const IRON = '#4a4f58';
export const BLACK = '#1c1f24';
export const YELLOW = '#f2b416';
export const ORANGE = '#cf5f1e';
export const RED_PAINT = '#a3221b';
export const NAVY = '#33435e';
export const GREEN_PAINT = '#4b6a55';
export const CREAM = '#c9c4b4';

export const T = 0.4; // wall thickness, centred on the room boundary

type Side = 'north' | 'south' | 'west' | 'east';

interface Opening {
  /** Position along the wall (world x or z). */
  at: number;
  width: number;
  /** Top of the opening, world y. */
  top: number;
  /** A window: the wall goes on below this height. */
  bottom?: number;
}

export const gap = (o: DoorSpec): Opening => ({
  at: o.axis === 'x' ? o.z : o.x,
  width: o.width,
  top: o.y + o.height,
});

/** One wall on a room boundary, with openings cut out, plus its colliders. */
export function wall(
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
    if (o.bottom) piece(o.at - o.width / 2, o.at + o.width / 2, bottom, o.bottom);
    piece(o.at - o.width / 2, o.at + o.width / 2, o.top, top);
    cursor = o.at + o.width / 2;
  }
  piece(cursor, to, bottom, top);
}

/**
 * Local frame of a wall's inner face: x runs along the wall (0 = middle), y is world
 * height, +z points into the room.
 */
export function onWall(kit: Kit, room: RoomId, side: Side, build: (length: number) => void) {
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

export function slab(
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
export function beam(
  kit: Kit,
  axis: 'x' | 'z',
  length: number,
  position: Vec,
  tint = IRON,
  scale = 1,
) {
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

export function duct(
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

export function cableTray(kit: Kit, axis: 'x' | 'z', length: number, position: Vec) {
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
export function doorFrame(kit: Kit, spec: DoorSpec, tint: string) {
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
export function cabinet(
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

export function crate(
  kit: Kit,
  tint: string,
  s: number,
  x: number,
  y: number,
  z: number,
  turn = 0,
) {
  kit.at([x, y, z], turn, () => {
    kit.box('paint', tint, [s, s * 0.8, s], [0, s * 0.4, 0], { bevel: 0.03, solid: true });
    for (const o of [-1, 1]) {
      kit.box('paint', IRON, [s + 0.04, 0.07, s + 0.04], [0, s * 0.4 + o * s * 0.32, 0]);
      kit.box('steel', STEEL, [0.07, s * 0.82, s + 0.05], [o * s * 0.36, s * 0.4, 0]);
    }
    kit.box('steel', IRON, [s * 0.3, 0.05, 0.06], [0, s * 0.55, s / 2 + 0.03]);
  });
}

export function barrel(kit: Kit, tint: string, x: number, y: number, z: number) {
  kit.cylinder('paint', tint, 0.31, 0.92, [x, y + 0.46, z], { sides: 18, solid: true });
  for (const h of [0.03, 0.31, 0.61, 0.9]) {
    kit.cylinder('paint', tint, 0.33, 0.045, [x, y + h, z], { sides: 18 });
  }
  kit.cylinder('steel', IRON, 0.05, 0.03, [x + 0.15, y + 0.935, z], { sides: 8 });
}

export function shelf(
  kit: Kit,
  w: number,
  x: number,
  y: number,
  z: number,
  turn: number,
  seed: number,
) {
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

/** What stops people at a railing: low enough to be jumped over, unlike the rail one sees. */
export const RAIL_SOLID = 0.88;

/** A railing on level ground, with posts, three rails and a kick plate. */
export function railing(
  kit: Kit,
  axis: 'x' | 'z',
  fixed: number,
  from: number,
  to: number,
  y: number,
) {
  const length = to - from;
  const middle = (from + to) / 2;
  const at = (along: number, height: number): Vec =>
    axis === 'x' ? [along, y + height, fixed] : [fixed, y + height, along];
  const along = (l: number, h: number, w: number): Vec => (axis === 'x' ? [l, h, w] : [w, h, l]);
  kit.pipe('paint', YELLOW, 0.03, [at(from, 0.98), at(to, 0.98)], false);
  for (const h of [0.36, 0.67]) kit.pipe('paint', YELLOW, 0.018, [at(from, h), at(to, h)], false);
  kit.box('paint', IRON, along(length, 0.13, 0.02), at(middle, 0.075), { bevel: 0.004 });
  const posts = Math.max(1, Math.round(length / 1.35));
  for (let i = 0; i <= posts; i++) {
    kit.box('paint', YELLOW, along(0.05, 0.98, 0.05), at(from + (length * i) / posts, 0.49));
  }
  kit.solid(along(length, RAIL_SOLID, 0.08), at(middle, RAIL_SOLID / 2));
}

/** Pilasters, kick plates, bumper rail and a stripe: what makes a flat wall industrial. */
export function dress(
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
  // In a corner a pilaster ends inside the wall it runs into, or it would show in the next room.
  const edge = length / 2 - T / 4;
  const upright = (surface: Surface, tint: string, x: number, size: Vec, y: number, z: number) => {
    const from = Math.max(x - size[0] / 2, -edge);
    const to = Math.min(x + size[0] / 2, edge);
    kit.box(surface, tint, [to - from, size[1], size[2]], [(from + to) / 2, y, z], {
      bevel: Math.min(0.045, (to - from) * 0.22),
    });
  };
  for (let i = 0; i <= n; i++) {
    const x = -length / 2 + i * step;
    if (blocked(x, 0.3)) continue;
    upright('wall', pilaster, x, [0.5, top - floor, 0.3], (top + floor) / 2, 0.12);
    upright('steel', IRON, x, [0.6, 0.3, 0.4], floor + 0.15, 0.14);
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

export function chair(kit: Kit, x: number, z: number, turn: number, y = 0) {
  kit.at([x, y, z], turn, () => {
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
