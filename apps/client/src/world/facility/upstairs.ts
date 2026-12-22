import {
  DOORS,
  FUSE_SPOTS,
  GAUGE,
  GROUND,
  INTERACT_POINTS,
  LADDER_WELL,
  LOWER_FLOOR,
  OPENINGS,
  ROOMS,
  STAIRWELL,
  UPPER_FLOOR,
  WELL,
} from '@deadair/shared';
import type { Kit } from './kit';
import {
  barrel,
  beam,
  BLACK,
  cabinet,
  cableTray,
  CEILING,
  chair,
  CONCRETE_DARK,
  CREAM,
  crate,
  doorFrame,
  dress,
  duct,
  gap,
  GREEN_PAINT,
  IRON,
  NAVY,
  onWall,
  ORANGE,
  RAIL_SOLID,
  railing,
  RED_PAINT,
  shelf,
  slab,
  STEEL,
  T,
  wall,
  YELLOW,
} from './parts';

/**
 * The upper floor of Power and the ways between the floors: the gallery round the generator hall,
 * the stairs, the switch room, the shift office, and the service shaft down to the pump office.
 */

const F = UPPER_FLOOR;
const POWER_STRIPE = '#b5781b';
const POWER_FRAME = '#a8741b';
const WATER_STRIPE = '#2f6076';
const BOARD = '#5a4632';

/** The window of the shift office: a look at the gallery and the hall. */
export const WINDOW = { at: 32.2, width: 2.4, bottom: F + 1, top: F + 2.3 };

export function gallery(kit: Kit) {
  const r = ROOMS.gallery;
  slab(kit, 'wall', CEILING, 'gallery', r.ceiling + 0.2, 0.4);
  wall(kit, 'z', r.minX, r.minZ, r.maxZ, F, r.ceiling);
  wall(kit, 'z', r.maxX, r.minZ, r.maxZ, F, r.ceiling, [
    gap(OPENINGS.stairsHigh),
    gap(DOORS.switchroom),
  ]);
  wall(kit, 'x', r.minZ, r.minX, r.maxX, F, r.ceiling);
  wall(kit, 'x', r.maxZ, r.minX, r.maxX, F, r.ceiling, [gap(DOORS.office), WINDOW]);
  for (const door of [DOORS.switchroom, DOORS.office, OPENINGS.stairsHigh]) {
    doorFrame(kit, door, POWER_FRAME);
  }
  const { at, width, bottom, top } = WINDOW;
  kit.sheet('glass', '#a9c0c9', [width, top - bottom], [at, (top + bottom) / 2, r.maxZ], 'z');
  for (const y of [bottom, top]) {
    kit.box('paint', IRON, [width + 0.16, 0.09, T + 0.1], [at, y, r.maxZ]);
  }
  for (const s of [-1, 0, 1]) {
    const x = at + (s * width) / 2;
    kit.box(
      'paint',
      IRON,
      [0.08, top - bottom, s ? T + 0.1 : 0.08],
      [x, (top + bottom) / 2, r.maxZ],
    );
  }

  // The floor: grating on joists, carried by a frame that hangs from the roof.
  for (const g of GROUND) {
    if (g.room !== 'gallery') continue;
    const [w, d] = [g.maxX - g.minX, g.maxZ - g.minZ];
    const [x, z] = [(g.minX + g.maxX) / 2, (g.minZ + g.maxZ) / 2];
    kit.sheet('grate', STEEL, [w, d], [x, F, z]);
    kit.solid([w, 0.2, d], [x, F - 0.1, z]);
    const across = w > d; // joists run from the wall to the edge
    const long = across ? w : d;
    const n = Math.round(long / 1.25);
    for (let i = 0; i <= n; i++) {
      const o = -long / 2 + (long * i) / n;
      kit.box(
        'paint',
        IRON,
        across ? [0.06, 0.16, d] : [w, 0.16, 0.06],
        across ? [x + o, F - 0.1, z] : [x, F - 0.1, z + o],
      );
    }
  }
  const wide = WELL.maxX - WELL.minX;
  const deep = WELL.maxZ - WELL.minZ;
  for (const z of [WELL.minZ - 0.1, WELL.maxZ + 0.1]) beam(kit, 'x', wide + 0.5, [27, F - 0.27, z]);
  for (const x of [WELL.minX - 0.1, WELL.maxX + 0.1]) beam(kit, 'z', deep + 0.5, [x, F - 0.27, 0]);
  for (const z of [WELL.minZ - 0.06, WELL.maxZ + 0.06]) {
    railing(kit, 'x', z, WELL.minX, WELL.maxX, F);
    kit.box('hazard', '#ffffff', [wide, 0.1, 0.02], [27, F - 0.06, z > 0 ? z - 0.07 : z + 0.07]);
  }
  for (const x of [WELL.minX - 0.06, WELL.maxX + 0.06]) {
    railing(kit, 'z', x, WELL.minZ, WELL.maxZ, F);
    kit.box('hazard', '#ffffff', [0.02, 0.1, deep], [x > 27 ? x - 0.07 : x + 0.07, F - 0.06, 0]);
  }
  for (const x of [WELL.minX - 0.06, 27, WELL.maxX + 0.06]) {
    for (const z of [WELL.minZ - 0.06, WELL.maxZ + 0.06]) {
      const height = r.ceiling - F + 0.4;
      kit.cylinder('paint', '#5b616b', 0.055, height, [x, F - 0.4 + height / 2, z], {
        sides: 10,
        solid: true,
      });
      kit.box('steel', IRON, [0.24, 0.05, 0.24], [x, F + 0.03, z]);
    }
  }

  const stripe = POWER_STRIPE;
  onWall(kit, 'gallery', 'north', (l) => dress(kit, l, F, r.ceiling, { every: 4, stripe }));
  onWall(kit, 'gallery', 'west', (l) =>
    dress(kit, l, F, r.ceiling, { every: 4, stripe, skip: [[4.6, 5.8]] }),
  );
  onWall(kit, 'gallery', 'south', (l) =>
    dress(kit, l, F, r.ceiling, {
      every: 4,
      stripe,
      skip: [
        [-1.65, 1.65],
        [-6.6, -3.8],
      ],
    }),
  );
  onWall(kit, 'gallery', 'east', (l) =>
    dress(kit, l, F, r.ceiling, {
      every: 4,
      stripe,
      skip: [
        [-5, -2],
        [1.35, 4.65],
      ],
    }),
  );

  // Under the roof: girders, air ducts, and a hoist for the generator.
  for (const x of [21, 24.6, 28.2, 31.8]) beam(kit, 'z', 15.6, [x, r.ceiling - 0.25, 0]);
  duct(kit, 'x', 15.4, 0.8, [27, 8.55, 6.9], '#7d838d');
  duct(kit, 'z', 13, 0.6, [20, 8.6, -0.7], '#7d838d');
  cableTray(kit, 'x', 15.2, [27, 8.7, -7.2]);
  kit.pipe('paint', YELLOW, 0.13, [
    [19.6, 8.1, -7.5],
    [34.4, 8.1, -7.5],
  ]);
  for (const z of [-2.6, 2.6]) beam(kit, 'x', 15.4, [27, 8.72, z], '#8c3029', 0.8);
  beam(kit, 'z', 6, [28.9, 8.36, 0], '#8c3029', 0.8);
  kit.box('paint', YELLOW, [0.6, 0.42, 0.8], [28.9, 7.98, 0.8], { bevel: 0.05 });
  kit.cylinder('dark', BLACK, 0.012, 0.75, [28.9, 7.4, 0.8], { sides: 6 });
  kit.box('steel', IRON, [0.16, 0.22, 0.1], [28.9, 6.95, 0.8], { bevel: 0.03 });
  kit.ring('steel', STEEL, 0.07, 0.022, [28.9, 6.78, 0.8]);
  // The exhaust of the generator goes up through the opening.
  kit.pipe('steel', '#7e6a55', 0.13, [
    [25.2, 4.85, -4.8],
    [25.2, r.ceiling, -4.8],
  ]);
  kit.solid([0.24, r.ceiling - 2.7, 0.24], [25.2, (r.ceiling + 2.7) / 2, -4.8]);
  // Things people left here.
  kit.at([19.5, F, 5.6], Math.PI / 2, () => {
    cabinet(kit, ORANGE, 1, 1.9, 0.42, 0, 0);
    cabinet(kit, '#7b828d', 0.8, 1.9, 0.42, 0.95, 0);
  });
  crate(kit, '#5d646f', 0.8, 19.8, F, -7.2, 0.15);
  barrel(kit, YELLOW, 20.7, F, -7.35);
}

export function stairs(kit: Kit) {
  const r = ROOMS.stairs;
  const { startX, endX, middleZ, landing, risers } = STAIRWELL;
  wall(kit, 'z', r.maxX, r.minZ, r.maxZ, -0.4, r.ceiling);
  wall(kit, 'x', r.minZ, r.minX, r.maxX, -0.4, r.ceiling);
  wall(kit, 'x', r.maxZ, r.minX, r.maxX, -0.4, r.ceiling);
  slab(kit, 'wall', CEILING, 'stairs', r.ceiling + 0.2, 0.4);
  const width = middleZ - r.minZ;
  const [low, high] = [r.minZ + width / 2, r.maxZ - width / 2];
  // The floor in front of the first flight.
  const apron = startX - r.minX + T / 2 + 0.3;
  kit.box('floor', '#a39f98', [apron, 0.4, width + T], [startX + 0.3 - apron / 2, -0.2, low], {
    bevel: 0.004,
    solid: true,
  });

  const [run, rise] = [(endX - startX) / risers, landing / risers];
  const angle = Math.atan2(landing, endX - startX);
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  const slant = Math.hypot(landing, endX - startX);
  /** From (x0, y0) up towards east (1) or west (-1). People walk on a ramp through the treads. */
  const flight = (x0: number, y0: number, z: number, up: 1 | -1) => {
    for (let k = 1; k < risers; k++) {
      const x = x0 + up * k * run;
      const y = y0 + k * rise;
      const w = width - T / 2;
      const side = z < middleZ ? z + T / 4 : z - T / 4;
      kit.box('paint', '#5b626d', [run, y - 0.05, w], [x, (y - 0.05) / 2, side], { bevel: 0.012 });
      kit.box('tread', STEEL, [run + 0.02, 0.05, w], [x, y - 0.025, side], { bevel: 0.006 });
      kit.box('paint', '#c98f10', [0.045, 0.056, w], [x - up * (run / 2 - 0.012), y - 0.026, side]);
    }
    kit.solid(
      [slant, 0.4, width],
      [(startX + endX) / 2 + up * 0.2 * sin, y0 + landing / 2 - 0.2 * cos, z],
      [0, 0, up * angle],
    );
  };
  flight(startX, 0, low, 1);
  flight(endX, landing, high, -1);

  // Half landing and upper landing: steel plate.
  const edge = endX - run / 2;
  kit.box(
    'tread',
    '#969ca6',
    [r.maxX - edge, 0.14, r.maxZ - r.minZ],
    [(r.maxX + edge) / 2, landing - 0.07, (r.minZ + r.maxZ) / 2],
  );
  kit.solid(
    [r.maxX - endX, 0.4, r.maxZ - r.minZ],
    [(r.maxX + endX) / 2, landing - 0.2, (r.minZ + r.maxZ) / 2],
  );
  const lip = startX + run / 2;
  kit.box('tread', '#969ca6', [lip - r.minX, 0.14, width], [(lip + r.minX) / 2, F - 0.07, high]);
  kit.solid([startX - r.minX + T / 2, 0.4, width], [(startX + r.minX - T / 2) / 2, F - 0.2, high]);
  for (const [x, y] of [
    [edge + 0.012, landing],
    [lip - 0.012, F],
  ] as const) {
    kit.box('paint', '#c98f10', [0.045, 0.056, width - T / 2], [x, y - 0.026, x > 40 ? low : high]);
  }
  // Closed under the second flight and the upper landing.
  kit.box(
    'paint',
    '#5b626d',
    [lip - r.minX, F - 0.14, 0.1],
    [(lip + r.minX) / 2, (F - 0.14) / 2, middleZ + 0.05],
  );
  kit.solid(
    [startX - r.minX, F - 0.2, 0.3],
    [(startX + r.minX) / 2, (F - 0.2) / 2, middleZ + 0.15],
  );
  const pieces = 7;
  for (let i = 0; i < pieces; i++) {
    const w = (endX - startX) / pieces;
    const x = startX + w * (i + 0.5);
    const top = F - ((x + w / 2 - startX) / (endX - startX)) * landing;
    kit.solid([w, top - 0.1, 0.3], [x, (top - 0.1) / 2, middleZ + 0.15]);
  }

  // The railing along the open side of the second flight, and handrails on the walls.
  const open = middleZ + 0.06;
  for (const [h, radius] of [
    [0.98, 0.03],
    [0.67, 0.018],
    [0.36, 0.018],
  ] as const) {
    kit.pipe(
      'paint',
      YELLOW,
      radius,
      [
        [r.minX + 0.2, F + h, open],
        [startX, F + h, open],
        [endX, landing + h, open],
      ],
      false,
    );
  }
  for (let k = 0; k <= risers; k += 3.5) {
    const y = F - (landing * k) / risers;
    kit.box('paint', YELLOW, [0.05, 1.02, 0.05], [startX + k * run, y + 0.47, open]);
  }
  kit.box('paint', YELLOW, [0.05, 0.98, 0.05], [r.minX + 0.28, F + 0.49, open]);
  kit.solid(
    [slant, RAIL_SOLID * cos, 0.08],
    [
      (startX + endX) / 2 + (RAIL_SOLID / 2) * cos * sin,
      (F + landing) / 2 + (RAIL_SOLID / 2) * cos * cos,
      middleZ + 0.04,
    ],
    [0, 0, -angle],
  );
  kit.solid(
    [startX - r.minX, RAIL_SOLID, 0.08],
    [(startX + r.minX) / 2, F + RAIL_SOLID / 2, middleZ + 0.04],
  );
  for (const [z, from, to] of [
    [r.minZ + 0.3, 0, landing],
    [r.maxZ - 0.3, F, landing],
  ] as const) {
    kit.pipe(
      'paint',
      YELLOW,
      0.028,
      [
        [startX - 1.4, from + 0.95, z],
        [startX, from + 0.95, z],
        [endX, to + 0.95, z],
        [endX + 1.2, to + 0.95, z],
      ],
      false,
    );
    for (const x of [startX - 1, startX + 1.2, endX - 0.8, endX + 0.9]) {
      const t = Math.min(1, Math.max(0, (x - startX) / (endX - startX)));
      const y = from + (to - from) * t + 0.92;
      const back = z < middleZ ? z - 0.05 : z + 0.05;
      kit.box('steel', IRON, [0.05, 0.05, 0.12], [x, y, back]);
    }
  }

  for (const [x, z] of [
    [38.6, r.minZ],
    [42.6, r.minZ],
    [38.6, r.maxZ],
    [42.6, r.maxZ],
  ] as const) {
    const inside = z < middleZ ? z + T / 2 + 0.06 : z - T / 2 - 0.06;
    kit.box('wall', CONCRETE_DARK, [0.5, r.ceiling, 0.18], [x, r.ceiling / 2, inside], {
      bevel: 0.04,
    });
  }
  for (const x of [38.6, 42.6]) beam(kit, 'z', 5.6, [x, r.ceiling - 0.2, middleZ], IRON, 0.8);
  kit.pipe('paint', '#93332b', 0.09, [
    [44.6, -0.1, -7.5],
    [44.6, r.ceiling, -7.5],
  ]);
  kit.pipe('steel', STEEL, 0.06, [
    [44.3, -0.1, -7.7],
    [44.3, r.ceiling, -7.7],
  ]);
  cableTray(kit, 'x', 9.4, [40, 8.05, -7.4]);
}

export function switchroom(kit: Kit) {
  const r = ROOMS.switchroom;
  slab(kit, 'floor', '#969ba4', 'switchroom', F - 0.15, 0.3);
  slab(kit, 'wall', CEILING, 'switchroom', r.ceiling + 0.2, 0.4);
  wall(kit, 'z', r.maxX, r.minZ, r.maxZ, F - 0.3, r.ceiling);
  wall(kit, 'x', r.maxZ, r.minX, r.maxX, F - 0.3, r.ceiling);
  wall(kit, 'x', r.minZ, ROOMS.stairs.maxX + T / 2, r.maxX, F - 0.3, r.ceiling);
  const stripe = POWER_STRIPE;
  const top = r.ceiling;
  onWall(kit, 'switchroom', 'north', (l) =>
    dress(kit, l, F, top, {
      every: 4,
      stripe,
      // The relay board, and the place of the injured worker.
      skip: [
        [0.6, 2.4],
        [4.2, 5.4],
      ],
    }),
  );
  onWall(kit, 'switchroom', 'south', (l) =>
    dress(kit, l, F, top, { every: 4, stripe, skip: [[0, 0.6]] }),
  );
  onWall(kit, 'switchroom', 'east', (l) => dress(kit, l, F, top, { every: 4 }));
  onWall(kit, 'switchroom', 'west', (l) =>
    dress(kit, l, F, top, {
      every: 5.3,
      stripe,
      // Local x runs from south to north: the doors at z = 11 and z = 3, the gauge between them.
      skip: [
        [-6.5, -3.5],
        [-1, 0.2],
        [1.35, 4.65],
      ],
    }),
  );
  for (const x of [38, 41, 44]) beam(kit, 'z', 15.6, [x, top - 0.18, 6], IRON, 0.7);

  // The gauge of the pumps, and their switch under it (Pressure.tsx).
  kit.at([r.minX + T / 2, F, GAUGE.z], Math.PI / 2, () => {
    kit.box('paint', '#59616e', [1.12, 1.78, 0.08], [0, 1.66, 0.04], { bevel: 0.02 });
    kit.ring('steel', STEEL, 0.47, 0.035, [0, GAUGE.y - F, 0.09]);
    kit.box('paint', '#8c939e', [0.66, 0.42, 0.13], [0, 1.1, 0.12], { bevel: 0.03 });
    kit.pipe('steel', STEEL, 0.03, [
      [0.44, 0.8, 0.05],
      [0.44, 0.05, 0.05],
    ]);
  });
  // The relay board (labels and lamps: Puzzles.tsx), fed from the cable duct above.
  kit.at([INTERACT_POINTS.relays.x, F, r.minZ + T / 2], 0, () => {
    kit.box('paint', '#59616e', [1.56, 1.32, 0.16], [0, 1.5, 0.08], { bevel: 0.03 });
    for (const x of [-0.6, 0.6]) {
      kit.box('paint', '#9a5a1c', [0.24, top - F - 2.14, 0.11], [x, (top - F + 2.14) / 2, 0.06]);
    }
    for (let i = 0; i < 3; i++) {
      kit.box('dark', BLACK, [1.42, 0.035, 0.05], [0, 0.945 + i * 0.32, 0.18], { bevel: 0.006 });
    }
  });

  // Switchgear: a double row in the middle and one along the east wall.
  const tints = ['#7b828d', '#8c939e', '#7b828d', ORANGE, '#8c939e', '#7b828d'];
  for (const [x, turn] of [
    [40.68, -Math.PI / 2],
    [41.32, Math.PI / 2],
  ] as const) {
    kit.at([x, F, 4.8], turn, () => {
      for (const [i, tint] of tints.entries()) {
        cabinet(kit, tint, 1.2, 2.2, 0.62, (i - 2.5) * 1.22, 0);
      }
    });
  }
  kit.at([46.42, F, 5.6], -Math.PI / 2, () => {
    for (let i = 0; i < 9; i++) {
      const tint = i % 4 === 1 ? '#5f6d84' : i % 3 === 0 ? '#8c939e' : '#7b828d';
      cabinet(kit, tint, 1.1, i % 4 === 1 ? 1.9 : 2.2, 0.6, (i - 4) * 1.14, 0);
    }
  });
  // Busbars from the gear to the hall.
  duct(kit, 'z', 8, 0.42, [41, 7.55, 4.8], '#9a5a1c');
  duct(kit, 'x', 5.4, 0.42, [38.1, 7.55, 1], '#9a5a1c');
  for (const z of [2, 4.4, 6.8]) kit.box('paint', '#9a5a1c', [0.3, 0.32, 0.3], [41, 7.35, z]);
  cableTray(kit, 'z', 15.2, [45.2, 7.8, 6]);
  cableTray(kit, 'x', 11.2, [41, 7.85, 12.6]);

  // Workbench. What lies on it is a fuse spot.
  const bench = FUSE_SPOTS[5]!;
  kit.at([bench.x, F, bench.z + 0.02], Math.PI, () => {
    kit.box('steel', STEEL, [2.6, 0.07, 0.72], [0, 0.93, 0], { solid: true });
    for (const x of [-1.2, 1.2]) kit.box('paint', NAVY, [0.09, 0.9, 0.6], [x, 0.45, 0]);
    kit.solid([2.6, 0.95, 0.72], [0, 0.47, 0]);
    kit.box('paint', '#3d4654', [2.6, 0.9, 0.05], [0, 1.6, -0.3]);
    for (let i = 0; i < 5; i++) {
      kit.box('steel', STEEL, [0.05, 0.26 + (i % 3) * 0.1, 0.03], [-1 + i * 0.36, 1.66, -0.26]);
    }
    kit.box('paint', GREEN_PAINT, [0.44, 0.24, 0.3], [0.95, 1.09, -0.08]);
    kit.box('paint', IRON, [0.3, 0.16, 0.24], [-0.95, 1.05, -0.06]);
  });
  // A cable drum and spare parts in the corner.
  kit.at([44.7, F, 12.7], 0.35, () => {
    for (const x of [-0.34, 0.34]) {
      kit.cylinder('paint', '#7a4a22', 0.66, 0.07, [x, 0.66, 0], { axis: 'x', sides: 22 });
    }
    kit.cylinder('dark', '#20242a', 0.46, 0.62, [0, 0.66, 0], { axis: 'x', sides: 20 });
    kit.solid([0.8, 1.3, 1.25], [0, 0.65, 0]);
  });
  crate(kit, '#5d646f', 0.9, 46.1, F, 12.9, -0.12);
  crate(kit, NAVY, 0.8, 42.3, F, 13.3, 0.1);
}

function desk(kit: Kit, x: number, y: number, z: number, turn: number, screens = 1) {
  kit.at([x, y, z], turn, () => {
    kit.box('paint', '#59616e', [1.7, 0.06, 0.8], [0, 0.75, 0], { bevel: 0.02 });
    for (const s of [-1, 1]) kit.box('paint', '#3a414d', [0.06, 0.73, 0.72], [s * 0.78, 0.36, 0]);
    kit.box('paint', '#4a525f', [0.42, 0.5, 0.66], [0.52, 0.46, 0]);
    kit.solid([1.7, 0.8, 0.8], [0, 0.4, 0]);
    for (let i = 0; i < screens; i++) {
      const at = screens > 1 ? -0.4 + i * 0.66 : -0.2;
      kit.box('dark', '#1f232a', [0.6, 0.38, 0.05], [at, 1.08, -0.2], { bevel: 0.015 });
      kit.box('dark', '#1f232a', [0.07, 0.16, 0.05], [at, 0.84, -0.22]);
      kit.box('dark', '#2a2f37', [0.44, 0.022, 0.16], [at, 0.79, 0.12], { bevel: 0.006 });
    }
    kit.box('dark', CREAM, [0.22, 0.014, 0.3], [0.62, 0.787, 0.1], { rotation: [0, 0.3, 0] });
    kit.box('dark', '#b9b29c', [0.21, 0.03, 0.29], [0.4, 0.795, 0.02], { rotation: [0, -0.2, 0] });
  });
}

export function office(kit: Kit) {
  const r = ROOMS.office;
  slab(kit, 'floor', '#8d8f94', 'office', F - 0.15, 0.3);
  slab(kit, 'wall', '#666b74', 'office', r.ceiling + 0.2, 0.4);
  wall(kit, 'z', r.minX, r.minZ, r.maxZ, F - 0.3, r.ceiling);
  wall(kit, 'x', r.maxZ, r.minX, r.maxX, F - 0.3, r.ceiling, [gap(OPENINGS.passage)]);
  wall(kit, 'z', r.maxX, r.minZ, r.maxZ, F - 0.3, ROOMS.switchroom.ceiling, [
    gap(OPENINGS.archway),
  ]);
  doorFrame(kit, OPENINGS.archway, POWER_FRAME);
  doorFrame(kit, OPENINGS.passage, POWER_FRAME);
  const stripe = '#7a5a2c';
  const top = r.ceiling;
  onWall(kit, 'office', 'north', (l) =>
    dress(kit, l, F, top, {
      every: 4,
      stripe,
      skip: [
        [-4.6, -2.2],
        [-1.65, 1.65],
        [3.8, 6.6],
      ],
    }),
  );
  onWall(kit, 'office', 'west', (l) =>
    dress(kit, l, F, top, { every: 6, stripe, skip: [[0.5, 1.1]] }),
  );
  onWall(kit, 'office', 'south', (l) =>
    dress(kit, l, F, top, { every: 5.3, stripe, skip: [[5, 7]] }),
  );
  onWall(kit, 'office', 'east', (l) =>
    dress(kit, l, F, top, {
      every: 4,
      stripe,
      skip: [
        [-4.5, -1.5],
        [4, 5.2],
      ],
    }),
  );
  for (const x of [22, 27, 32]) beam(kit, 'z', 11.6, [x, top - 0.16, 14], IRON, 0.6);
  duct(kit, 'x', 15.4, 0.5, [27, top - 0.4, 18.6], '#7d838d');

  // Desks of the shift crew.
  for (const z of [13.55, 14.4]) {
    const turn = z > 14 ? 0 : Math.PI;
    desk(kit, 24.6, F, z, turn);
    chair(kit, 24.4, z > 14 ? 15.25 : 12.7, z > 14 ? Math.PI + 0.3 : 0.2, F);
  }
  // A table for the hand-over.
  kit.at([30.6, F, 13.9], 0.06, () => {
    kit.box('paint', '#6a5138', [2.3, 0.06, 1.1], [0, 0.75, 0], { bevel: 0.02 });
    for (const x of [-0.95, 0.95])
      for (const z of [-0.4, 0.4]) kit.box('steel', IRON, [0.07, 0.73, 0.07], [x, 0.36, z]);
    kit.solid([2.3, 0.8, 1.1], [0, 0.4, 0]);
    kit.box('dark', CREAM, [0.3, 0.012, 0.42], [-0.3, 0.787, 0.1], { rotation: [0, 0.5, 0] });
    kit.cylinder('paint', RED_PAINT, 0.045, 0.1, [0.55, 0.83, -0.2], { sides: 12 });
  });
  chair(kit, 30.1, 12.9, 0.1, F);
  chair(kit, 31.4, 14.95, 3.3, F);
  chair(kit, 32.3, 13.8, -1.4, F);
  // Lockers, files, and the shelf with a fuse spot.
  kit.at([19.46, F, 10.6], Math.PI / 2, () => {
    for (let i = 0; i < 5; i++) {
      cabinet(kit, i % 2 ? '#5f6d84' : NAVY, 0.6, 1.95, 0.5, (i - 2) * 0.63, 0);
    }
  });
  const spot = FUSE_SPOTS[4]!;
  shelf(kit, 1.7, spot.x, F, spot.z, Math.PI, 44);
  kit.at([32.9, F, 19.5], Math.PI, () => {
    cabinet(kit, '#7b828d', 0.55, 1.35, 0.55, -0.6, 0);
    cabinet(kit, '#7b828d', 0.55, 1.35, 0.55, 0, 0);
    cabinet(kit, '#6d747f', 0.55, 1.35, 0.55, 0.6, 0);
  });
  shelf(kit, 2.2, 26.6, F, 19.5, Math.PI, 51);
  kit.at([34.4, F, 16.4], -Math.PI / 2, () => {
    cabinet(kit, CREAM, 1.2, 0.86, 0.55, 0, 0);
    kit.box('dark', BLACK, [0.3, 0.34, 0.26], [-0.3, 1.1, 0], { bevel: 0.03 });
    kit.box('steel', STEEL, [0.36, 0.26, 0.3], [0.25, 1.06, 0], { bevel: 0.02 });
  });
  // Notice board by the door: the start-up sheet may hang here.
  kit.box('paint', BOARD, [1.5, 1.05, 0.05], [23.6, F + 1.6, 8.23], { bevel: 0.015 });
}

export function shaft(kit: Kit) {
  const r = ROOMS.shaft;
  const L = LOWER_FLOOR;
  const { minZ: edge } = LADDER_WELL;
  const tint = '#8b949f';
  for (const x of [r.minX, r.maxX]) wall(kit, 'z', x, r.minZ, r.maxZ, L - 0.4, r.ceiling, [], tint);
  wall(kit, 'x', r.maxZ, r.minX, r.maxX, ROOMS.pumpoffice.ceiling, r.ceiling, [], tint);
  slab(kit, 'wall', CEILING, 'shaft', r.ceiling + 0.2, 0.4);
  // The passage: grating over a dark duct, ending at the ladder.
  const length = edge - r.minZ;
  kit.sheet('grate', STEEL, [r.maxX - r.minX, length], [21, F, r.minZ + length / 2]);
  kit.solid([r.maxX - r.minX, 0.2, length], [21, F - 0.1, r.minZ + length / 2]);
  kit.box('dark', '#0d0f12', [r.maxX - r.minX, 0.05, length], [21, F - 0.45, r.minZ + length / 2]);
  for (let z = r.minZ + 0.5; z < edge; z += 0.9)
    kit.box('paint', IRON, [1.8, 0.14, 0.06], [21, F - 0.09, z]);
  kit.box('hazard', '#ffffff', [1.6, 0.12, 0.12], [21, F - 0.055, edge - 0.055], { bevel: 0.01 });
  wall(kit, 'x', edge - T / 2, r.minX, r.maxX, L - 0.4, F - 0.12, [], tint);
  kit.box('floor', '#7f8892', [2.4, 0.4, r.maxZ - edge + T], [21, L - 0.2, (edge + r.maxZ) / 2], {
    bevel: 0.004,
    solid: true,
  });
  // Ladder: stiles that reach above the edge to hold on to, and rungs.
  const z = edge + 0.13;
  for (const s of [-1, 1]) {
    kit.pipe(
      'paint',
      YELLOW,
      0.028,
      [
        [21 + s * 0.25, L + 0.02, z],
        [21 + s * 0.25, F + 1.05, z],
        [21 + s * 0.25, F + 1.05, z - 0.42],
        [21 + s * 0.25, F, z - 0.42],
      ],
      false,
    );
    for (let y = L + 0.5; y < F; y += 1.55) {
      kit.box('steel', IRON, [0.05, 0.05, 0.16], [21 + s * 0.25, y, z - 0.07]);
    }
  }
  for (let y = L + 0.3; y < F + 0.05; y += 0.3) {
    kit.cylinder('steel', STEEL, 0.017, 0.5, [21, y, z], { axis: 'x', sides: 8 });
  }
  kit.pipe('paint', '#3f6a8c', 0.08, [
    [20.34, L, 25.66],
    [20.34, r.ceiling, 25.66],
  ]);
  kit.pipe('steel', STEEL, 0.05, [
    [21.68, L, 25.68],
    [21.68, r.ceiling, 25.68],
  ]);
  cableTray(kit, 'z', 5.6, [20.5, r.ceiling - 0.3, 23]);
  kit.pipe('steel', STEEL, 0.05, [
    [21.7, r.ceiling - 0.3, 20.2],
    [21.7, r.ceiling - 0.3, 25.7],
  ]);
}

export function pumpoffice(kit: Kit) {
  const r = ROOMS.pumpoffice;
  const L = LOWER_FLOOR;
  const tint = '#8b949f';
  slab(kit, 'floor', '#7f8892', 'pumpoffice', L - 0.2, 0.4);
  slab(kit, 'wall', CEILING, 'pumpoffice', r.ceiling + 0.2, 0.4);
  wall(kit, 'x', r.minZ, r.minX, r.maxX, L - 0.4, r.ceiling, [gap(DOORS.hatch)], tint);
  wall(kit, 'x', r.maxZ, r.minX, r.maxX, L - 0.4, r.ceiling, [], tint);
  wall(kit, 'z', r.maxX, r.minZ, r.maxZ, L - 0.4, r.ceiling, [], tint);
  doorFrame(kit, DOORS.hatch, '#8c3029');
  const stripe = WATER_STRIPE;
  const top = r.ceiling;
  onWall(kit, 'pumpoffice', 'north', (l) =>
    dress(kit, l, L, top, {
      every: 4.6,
      stripe,
      // From west to east: the injured worker, the notice board, the relay plan, the hatch.
      skip: [
        [-4.2, -3],
        [-2.6, -0.2],
        [0.6, 2.8],
        [4.1, 6.4],
      ],
    }),
  );
  onWall(kit, 'pumpoffice', 'south', (l) => dress(kit, l, L, top, { every: 4.6, stripe }));
  onWall(kit, 'pumpoffice', 'east', (l) =>
    dress(kit, l, L, top, { every: 5.5, stripe, skip: [[-2.6, -2]] }),
  );
  onWall(kit, 'pumpoffice', 'west', (l) =>
    dress(kit, l, L, top, {
      every: 5.5,
      stripe,
      skip: [
        [-3.7, -1.9],
        [-1.2, 2.2],
      ],
    }),
  );
  // The code lock next to the hatch (keys and lamp: Puzzles.tsx).
  const lock = INTERACT_POINTS.keypad;
  kit.at([lock.x, lock.y, r.minZ + T / 2], 0, () => {
    kit.box('paint', '#8c939e', [0.24, 0.36, 0.1], [0, 0, 0.05], { bevel: 0.02 });
    kit.pipe('steel', STEEL, 0.02, [
      [0, 0.18, 0.05],
      [0, 0.52, 0.05],
      [-0.3, 0.52, 0.05],
    ]);
  });
  for (const x of [12, 16, 20]) beam(kit, 'z', 10.6, [x, top - 0.14, 31.5], IRON, 0.55);
  for (const [z, radius] of [
    [35.9, 0.16],
    [36.35, 0.1],
  ] as const) {
    kit.pipe('paint', '#3f6a8c', radius, [
      [9.3, top - 0.35, z],
      [22.7, top - 0.35, z],
    ]);
  }
  kit.pipe('steel', STEEL, 0.06, [
    [9.3, top - 0.3, 26.5],
    [22.7, top - 0.3, 26.5],
  ]);

  desk(kit, 15.6, L, 31.4, Math.PI / 2, 2);
  chair(kit, 16.7, 31.3, -Math.PI / 2 - 0.2, L);
  desk(kit, 14.7, L, 31.4, -Math.PI / 2);
  chair(kit, 13.6, 31.7, Math.PI / 2 + 0.3, L);
  kit.at([16.9, L, 36.5], Math.PI, () => {
    for (let i = 0; i < 4; i++) {
      cabinet(kit, i % 2 ? '#3b6076' : '#4d6f83', 0.6, 1.95, 0.5, (i - 1.5) * 0.63, 0);
    }
  });
  kit.at([22.5, L, 32.4], -Math.PI / 2, () => {
    cabinet(kit, '#7b828d', 1.1, 2, 0.55, -1.2, 0);
    cabinet(kit, '#3b6076', 1.1, 2, 0.55, 0, 0);
    cabinet(kit, '#7b828d', 1.1, 1.5, 0.55, 1.2, 0);
  });
  shelf(kit, 1.7, 10.5, L, 26.55, 0, 63);
  crate(kit, '#7a4a22', 1, 21.9, L, 36.1, 0.1);
  crate(kit, NAVY, 0.7, 20.7, L, 36.4, -0.2);
  barrel(kit, '#2f6f93', 10, L, 36.4);
  // Notice board: the start-up sheet may hang here.
  kit.box('paint', BOARD, [1.5, 1.05, 0.05], [14.6, L + 1.6, 26.23], { bevel: 0.015 });
}
