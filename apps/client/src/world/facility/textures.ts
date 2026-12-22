import {
  CanvasTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
  type Texture,
} from 'three';

/**
 * Every surface in the facility is generated here at load time (about half a second),
 * so there are no texture downloads and no third-party art. All maps tile seamlessly.
 */

const SIZE = 512;

/** Deterministic random numbers (mulberry32): the building looks the same for everyone. */
export function seeded(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Field = Float32Array;

/** Tileable fractal value noise in 0…1. `cells` is the lattice size of the first octave. */
function fbm(seed: number, cells: number, octaves: number, stretchY = 1): Field {
  const out = new Float32Array(SIZE * SIZE);
  const random = seeded(seed);
  let amplitude = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const nx = cells << o;
    const ny = Math.max(1, Math.round(nx * stretchY));
    const lattice = new Float32Array(nx * ny);
    for (let i = 0; i < lattice.length; i++) lattice[i] = random();
    for (let y = 0; y < SIZE; y++) {
      const fy = (y / SIZE) * ny;
      const y0 = Math.floor(fy);
      const ty = fy - y0;
      const sy = ty * ty * (3 - 2 * ty);
      const row0 = (y0 % ny) * nx;
      const row1 = ((y0 + 1) % ny) * nx;
      for (let x = 0; x < SIZE; x++) {
        const fx = (x / SIZE) * nx;
        const x0 = Math.floor(fx);
        const tx = fx - x0;
        const sx = tx * tx * (3 - 2 * tx);
        const c0 = x0 % nx;
        const c1 = (x0 + 1) % nx;
        const a = lattice[row0 + c0]! * (1 - sx) + lattice[row0 + c1]! * sx;
        const b = lattice[row1 + c0]! * (1 - sx) + lattice[row1 + c1]! * sx;
        out[y * SIZE + x]! += (a * (1 - sy) + b * sy) * amplitude;
      }
    }
    total += amplitude;
    amplitude *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i]! /= total;
  return out;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function toTexture(
  fill: (i: number, x: number, y: number) => [number, number, number],
  color: boolean,
): DataTexture {
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      const [r, g, b] = fill(i, x, y);
      data[i * 4] = clamp01(r) * 255;
      data[i * 4 + 1] = clamp01(g) * 255;
      data[i * 4 + 2] = clamp01(b) * 255;
      data[i * 4 + 3] = 255;
    }
  }
  const texture = new DataTexture(data, SIZE, SIZE, RGBAFormat, UnsignedByteType);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  if (color) texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function normalFrom(height: Field, strength: number): DataTexture {
  const at = (x: number, y: number) => height[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)]!;
  return toTexture((_, x, y) => {
    const dx = (at(x - 1, y) - at(x + 1, y)) * strength;
    const dy = (at(x, y - 1) - at(x, y + 1)) * strength;
    const l = 1 / Math.hypot(dx, dy, 1);
    return [dx * l * 0.5 + 0.5, dy * l * 0.5 + 0.5, l * 0.5 + 0.5];
  }, false);
}

/** Distance (pixels) to the nearest line of a repeating grid. */
const toGrid = (v: number, step: number) => {
  const m = v % step;
  return Math.min(m, step - m);
};

export interface SurfaceMaps {
  map: Texture;
  normalMap: Texture;
  /** Green channel = roughness, as three.js expects. */
  roughnessMap: Texture;
}

export interface FacilityTextures {
  wall: SurfaceMaps;
  floor: SurfaceMaps;
  metal: SurfaceMaps;
  tread: SurfaceMaps;
  /** Bars with gaps between them: the alpha channel is the pattern. */
  grate: Texture;
  water: Texture;
  hazard: Texture;
  smoke: Texture;
}

function createWall(broad: Field, fine: Field, streaks: Field): SurfaceMaps {
  // 1 tile = 4 m: cast concrete in 2 m × 1 m shutter panels with tie holes and run-off.
  const height = new Float32Array(SIZE * SIZE);
  const holes: [number, number][] = [];
  for (let y = 64; y < SIZE; y += 128)
    for (let x = 48; x < SIZE; x += 80) holes.push([x + (x > 256 ? 16 : 0), y]);
  const seam = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      const line = Math.min(toGrid(x, 256), toGrid(y, 128));
      seam[i] = 1 - smooth(0.6, 2.6, line);
      let hole = 0;
      for (const [hx, hy] of holes) {
        const d = Math.abs(x - hx) + Math.abs(y - hy) < 14 ? Math.hypot(x - hx, y - hy) : 99;
        if (d < 6) hole = Math.max(hole, 1 - smooth(3, 5.5, d));
      }
      seam[i] = Math.max(seam[i], hole);
      const pit = smooth(0.68, 0.74, fine[(i * 7) % fine.length]!) * 0.25;
      height[i] = broad[i]! * 0.5 + fine[i]! * 0.35 - seam[i] * 0.9 - pit;
    }
  }
  return {
    map: toTexture((i, _x, y) => {
      const run = smooth(0.52, 0.8, streaks[i]!) * 0.34;
      const damp = smooth(0.5, 0.75, broad[i]!) * 0.16;
      const v = 0.63 + (fine[i]! - 0.5) * 0.3 + (broad[i]! - 0.5) * 0.22 - run - damp;
      const shade = v * (1 - seam[i]! * 0.6) * (0.96 + 0.04 * Math.sin(y * 0.05));
      return [shade, shade * 0.985, shade * 0.96];
    }, true),
    normalMap: normalFrom(height, 3.2),
    roughnessMap: toTexture((i) => {
      const r = 0.86 - smooth(0.5, 0.8, streaks[i]!) * 0.3 + (fine[i]! - 0.5) * 0.15;
      return [r, r, r];
    }, false),
  };
}

function createFloor(broad: Field, fine: Field, wet: Field): SurfaceMaps {
  // 1 tile = 6 m: worn slabs with cracks and standing water (very low roughness).
  const height = new Float32Array(SIZE * SIZE);
  const crack = new Float32Array(SIZE * SIZE);
  const puddle = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      const joint = 1 - smooth(0.7, 2.4, Math.min(toGrid(x, 256), toGrid(y, 256)));
      const vein = 1 - smooth(0.0, 0.012, Math.abs(broad[i]! - 0.5));
      crack[i] = Math.max(joint, vein * 0.55 * smooth(0.45, 0.6, wet[(i + 4096) % wet.length]!));
      puddle[i] = smooth(0.5, 0.6, wet[i]!);
      height[i] = (broad[i]! * 0.3 + fine[i]! * 0.4) * (1 - puddle[i] * 0.93) - crack[i] * 0.8;
    }
  }
  return {
    map: toTexture((i) => {
      const v = 0.46 + (fine[i]! - 0.5) * 0.26 + (broad[i]! - 0.5) * 0.24;
      const shade = v * (1 - crack[i]! * 0.55) * (1 - puddle[i]! * 0.42);
      return [shade, shade * 0.99, shade * 0.98];
    }, true),
    normalMap: normalFrom(height, 2.4),
    roughnessMap: toTexture((i) => {
      const dry = 0.58 + (fine[i]! - 0.5) * 0.3;
      const r = dry * (1 - puddle[i]!) + 0.07 * puddle[i]!;
      return [r, r, r];
    }, false),
  };
}

function createMetal(broad: Field, fine: Field, streaks: Field): SurfaceMaps {
  // Near-white with grime, tinted by vertex colours: one material paints every machine.
  const scratches = new Float32Array(SIZE * SIZE);
  const random = seeded(77);
  for (let n = 0; n < 130; n++) {
    let x = random() * SIZE;
    let y = random() * SIZE;
    const angle = random() * Math.PI * 2;
    const length = 12 + random() * 60;
    const depth = 0.3 + random() * 0.7;
    for (let s = 0; s < length; s++) {
      x += Math.cos(angle);
      y += Math.sin(angle);
      const px = ((Math.round(x) % SIZE) + SIZE) % SIZE;
      const py = ((Math.round(y) % SIZE) + SIZE) % SIZE;
      scratches[py * SIZE + px] = depth;
    }
  }
  const height = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < height.length; i++) {
    height[i] = broad[i]! * 0.25 + fine[i]! * 0.12 - scratches[i]! * 0.12;
  }
  return {
    map: toTexture((i) => {
      const grime = smooth(0.58, 0.85, broad[i]!) * 0.26 + smooth(0.68, 0.9, streaks[i]!) * 0.2;
      const v = 0.95 - grime + (fine[i]! - 0.5) * 0.12 + scratches[i]! * 0.08;
      // Grime is slightly rusty.
      return [v, v - grime * 0.07, v - grime * 0.14];
    }, true),
    normalMap: normalFrom(height, 2.2),
    roughnessMap: toTexture((i) => {
      const r =
        0.72 + smooth(0.45, 0.8, broad[i]!) * 0.28 - scratches[i]! * 0.25 + (fine[i]! - 0.5) * 0.2;
      return [r, r, r];
    }, false),
  };
}

function createTread(broad: Field, fine: Field): SurfaceMaps {
  // 1 tile = 1.5 m: diamond plate.
  const height = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const cx = x % 64;
      const cy = y % 64;
      const flip = (Math.floor(x / 64) + Math.floor(y / 64)) % 2 === 0 ? 1 : -1;
      const u = (cx - 32 + flip * (cy - 32)) / Math.SQRT2;
      const v = (cx - 32 - flip * (cy - 32)) / Math.SQRT2;
      height[y * SIZE + x] = 1 - smooth(0.7, 1.1, Math.hypot(u / 25, v / 6));
    }
  }
  return {
    map: toTexture((i) => {
      const v = 0.6 + height[i]! * 0.24 - smooth(0.5, 0.8, broad[i]!) * 0.3 + fine[i]! * 0.1;
      return [v, v * 0.985, v * 0.96];
    }, true),
    normalMap: normalFrom(height, 2.4),
    roughnessMap: toTexture((i) => {
      const r = 0.62 - height[i]! * 0.25 + (broad[i]! - 0.5) * 0.4;
      return [r, r, r];
    }, false),
  };
}

function createGrate(broad: Field, fine: Field): Texture {
  // 1 tile = 0.6 m: bearing bars every 5 cm, thinner cross bars every 10 cm.
  const texture = toTexture((i, x, y) => {
    const across = toGrid(y, SIZE / 6) < 4;
    const v = (across ? 0.5 : 0.62) - smooth(0.5, 0.8, broad[i]!) * 0.22 + (fine[i]! - 0.5) * 0.3;
    // Light catches one edge of every bar.
    const edge = !across && (x % (SIZE / 12)) - 6 > 0 && (x % (SIZE / 12)) - 6 < 3 ? 0.14 : 0;
    return [v + edge, (v + edge) * 0.985, (v + edge) * 0.95];
  }, true);
  const data = texture.image.data as Uint8Array;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const bar = 1 - smooth(6.5, 8.5, toGrid(x, SIZE / 12));
      const cross = 1 - smooth(3, 5, toGrid(y, SIZE / 6));
      data[(y * SIZE + x) * 4 + 3] = Math.max(bar, cross) * 255;
    }
  }
  return texture;
}

function createHazard(broad: Field, fine: Field): Texture {
  return toTexture((i, x, y) => {
    const stripe = (x + y) % 256 < 128;
    const worn = smooth(0.56, 0.66, fine[i]! * 0.6 + broad[i]! * 0.4);
    const k = 0.85 + (fine[i]! - 0.5) * 0.3;
    const paint = stripe ? [0.86, 0.56, 0.07] : [0.055, 0.055, 0.06];
    return [
      paint[0]! * k * (1 - worn) + 0.2 * worn,
      paint[1]! * k * (1 - worn) + 0.19 * worn,
      paint[2]! * k * (1 - worn) + 0.18 * worn,
    ];
  }, true);
}

function createSmoke(): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d')!;
  const random = seeded(5);
  for (let i = 0; i < 26; i++) {
    const a = random() * Math.PI * 2;
    const d = random() * 26;
    const r = 16 + random() * 22;
    const x = 64 + Math.cos(a) * d;
    const y = 64 + Math.sin(a) * d;
    const g = context.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.13)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = g;
    context.fillRect(0, 0, 128, 128);
  }
  return new CanvasTexture(canvas);
}

let cached: FacilityTextures | null = null;

/** Built once per page load and shared by the menu backdrop and the game. */
export function facilityTextures(): FacilityTextures {
  if (cached) return cached;
  const broad = fbm(11, 4, 5);
  const fine = fbm(23, 32, 4);
  const streaks = fbm(31, 24, 3, 0.09);
  const wet = fbm(47, 3, 4);
  const waves = fbm(59, 8, 4);
  cached = {
    wall: createWall(broad, fine, streaks),
    floor: createFloor(broad, fine, wet),
    metal: createMetal(broad, fine, streaks),
    tread: createTread(broad, fine),
    grate: createGrate(broad, fine),
    water: normalFrom(waves, 7),
    hazard: createHazard(broad, fine),
    smoke: createSmoke(),
  };
  return cached;
}
