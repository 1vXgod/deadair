import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Euler,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * A small modelling kit. Parts are bevelled (edges catch the light, which is most of
 * what separates a "machine" from a "box"), coloured per vertex, and merged per surface,
 * so a room with hundreds of parts still costs a handful of draw calls.
 */

export type Surface =
  | 'wall'
  | 'floor'
  | 'paint'
  | 'steel'
  | 'tread'
  | 'hazard'
  | 'dark'
  | 'glow'
  /** Open steel grating: see-through. */
  | 'grate'
  | 'glass';
/** Light passes through these. */
export const SEE_THROUGH: ReadonlySet<Surface> = new Set(['glow', 'grate', 'glass']);
/** Metres covered by one repeat of each surface's texture. */
const TILE: Record<Surface, number> = {
  wall: 4,
  floor: 6,
  paint: 2.2,
  steel: 1.6,
  tread: 1.5,
  hazard: 1.2,
  dark: 2,
  glow: 1,
  grate: 0.6,
  glass: 1,
};

export type Vec = readonly [number, number, number];

export interface BoxCollider {
  position: Vec;
  /** Half extents. */
  half: Vec;
  rotation?: Vec;
}

const v = new Vector3();
const n = new Vector3();

/** A box with chamfered edges: 44 flat triangles. */
export function chamferBox(w: number, h: number, d: number, bevel: number): BufferGeometry {
  const half = [w / 2, h / 2, d / 2] as const;
  const b = Math.min(bevel, half[0] * 0.9, half[1] * 0.9, half[2] * 0.9);
  const triangles: number[] = [];
  const push = (points: Vector3[]) => {
    const [p0, p1, p2] = points as [Vector3, Vector3, Vector3];
    n.subVectors(p1, p0).cross(v.subVectors(p2, p0));
    const center = points.reduce((acc, p) => acc.add(p), new Vector3());
    const ordered = n.dot(center) < 0 ? [...points].reverse() : points;
    for (let i = 1; i < ordered.length - 1; i++) {
      for (const p of [ordered[0]!, ordered[i]!, ordered[i + 1]!]) triangles.push(p.x, p.y, p.z);
    }
  };
  /** Point on the face `axis`/`sign`, at the inset corner (s1, s2) of the other two axes. */
  const point = (axis: number, sign: number, s: readonly number[]) => {
    const c = [0, 0, 0];
    for (let i = 0; i < 3; i++) c[i] = i === axis ? sign * half[i]! : s[i]! * (half[i]! - b);
    return new Vector3(c[0], c[1], c[2]);
  };
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3;
    const w2 = (axis + 2) % 3;
    for (const sign of [-1, 1]) {
      const corner = (a: number, c: number) => {
        const s = [0, 0, 0];
        s[u] = a;
        s[w2] = c;
        return point(axis, sign, s);
      };
      push([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)]);
      // Edges shared with the next axis (each edge once).
      for (const other of [-1, 1]) {
        const s0 = [0, 0, 0];
        s0[axis] = sign;
        s0[u] = other;
        const s1 = [...s0];
        s0[w2] = -1;
        s1[w2] = 1;
        push([
          point(axis, sign, s0),
          point(axis, sign, s1),
          point(u, other, s1),
          point(u, other, s0),
        ]);
      }
    }
  }
  for (const x of [-1, 1])
    for (const y of [-1, 1])
      for (const z of [-1, 1]) {
        const s = [x, y, z];
        push([point(0, x, s), point(1, y, s), point(2, z, s)]);
      }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(triangles), 3));
  geometry.computeVertexNormals();
  return geometry;
}

const matrix = new Matrix4();
const quaternion = new Quaternion();
const euler = new Euler();
const ONE = new Vector3(1, 1, 1);
const UP = new Vector3(0, 1, 0);
const color = new Color();

export interface Placement {
  rotation?: Vec;
  bevel?: number;
  /** Also stops players. */
  solid?: boolean;
}

export class Kit {
  private readonly parts = new Map<Surface, BufferGeometry[]>();
  readonly colliders: BoxCollider[] = [];
  /** Everything added is placed relative to this frame. */
  private readonly frames: Matrix4[] = [new Matrix4()];

  /** Runs `build` with its coordinates moved and turned (radians around Y). */
  at(position: Vec, rotationY: number, build: () => void) {
    const frame = this.frames
      .at(-1)!
      .clone()
      .multiply(
        new Matrix4().compose(
          new Vector3(...position),
          new Quaternion().setFromAxisAngle(UP, rotationY),
          ONE,
        ),
      );
    this.frames.push(frame);
    build();
    this.frames.pop();
  }

  add(surface: Surface, tint: string, source: BufferGeometry, position: Vec, rotation?: Vec) {
    const geometry = source.index ? source.toNonIndexed() : source;
    geometry.deleteAttribute('uv');
    euler.set(rotation?.[0] ?? 0, rotation?.[1] ?? 0, rotation?.[2] ?? 0);
    matrix.compose(new Vector3(...position), quaternion.setFromEuler(euler), ONE);
    geometry.applyMatrix4(matrix.premultiply(this.frames.at(-1)!));
    const count = geometry.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    color.set(tint);
    for (let i = 0; i < count; i++) color.toArray(colors, i * 3);
    geometry.setAttribute('color', new BufferAttribute(colors, 3));
    worldUv(geometry, TILE[surface]);
    const list = this.parts.get(surface);
    if (list) list.push(geometry);
    else this.parts.set(surface, [geometry]);
  }

  box(surface: Surface, tint: string, size: Vec, position: Vec, options: Placement = {}) {
    const bevel = options.bevel ?? Math.min(0.035, Math.min(...size) * 0.22);
    this.add(surface, tint, chamferBox(...size, bevel), position, options.rotation);
    if (options.solid) this.solid(size, position, options.rotation);
  }

  /** Cylinder or cone along an axis. */
  cylinder(
    surface: Surface,
    tint: string,
    radius: number,
    length: number,
    position: Vec,
    options: { axis?: 'x' | 'y' | 'z'; sides?: number; topRadius?: number; solid?: boolean } = {},
  ) {
    const { axis = 'y', sides = 16, topRadius = radius } = options;
    const geometry = new CylinderGeometry(topRadius, radius, length, sides, 1);
    const rotation: Vec =
      axis === 'x' ? [0, 0, -Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0];
    this.add(surface, tint, geometry, position, rotation);
    if (options.solid) {
      const r = Math.max(radius, topRadius) * 0.92;
      const size: Vec =
        axis === 'x'
          ? [length, r * 2, r * 2]
          : axis === 'z'
            ? [r * 2, r * 2, length]
            : [r * 2, length, r * 2];
      this.solid(size, position);
    }
  }

  /** A flat sheet without thickness: lying, or standing along x or z. */
  sheet(
    surface: Surface,
    tint: string,
    [width, depth]: readonly [number, number],
    position: Vec,
    facing: 'up' | 'z' | 'x' = 'up',
  ) {
    const rotation: Vec =
      facing === 'up' ? [-Math.PI / 2, 0, 0] : facing === 'x' ? [0, Math.PI / 2, 0] : [0, 0, 0];
    this.add(surface, tint, new PlaneGeometry(width, depth), position, rotation);
  }

  ring(
    surface: Surface,
    tint: string,
    radius: number,
    tube: number,
    position: Vec,
    rotation?: Vec,
  ) {
    this.add(surface, tint, new TorusGeometry(radius, tube, 8, 28), position, rotation);
  }

  sphere(surface: Surface, tint: string, radius: number, position: Vec) {
    this.add(surface, tint, new SphereGeometry(radius, 14, 10), position);
  }

  /** Straight runs between points, with rounded elbows and flanges at the ends. */
  pipe(surface: Surface, tint: string, radius: number, points: Vec[], flanges = true) {
    for (let i = 0; i < points.length - 1; i++) {
      const a = new Vector3(...points[i]!);
      const b = new Vector3(...points[i + 1]!);
      const direction = b.clone().sub(a);
      const length = direction.length();
      direction.normalize();
      const angles = new Euler().setFromQuaternion(
        new Quaternion().setFromUnitVectors(UP, direction),
      );
      const rotation: Vec = [angles.x, angles.y, angles.z];
      const middle = a.clone().add(b).multiplyScalar(0.5);
      this.add(
        surface,
        tint,
        new CylinderGeometry(radius, radius, length, 12, 1),
        middle.toArray(),
        rotation,
      );
      if (flanges) {
        const count = Math.max(1, Math.floor(length / 2.6));
        for (let k = 0; k <= count; k++) {
          const p = a.clone().addScaledVector(direction, (length * k) / count);
          this.add(
            surface,
            tint,
            new CylinderGeometry(radius * 1.32, radius * 1.32, 0.07, 12, 1),
            p.toArray(),
            rotation,
          );
        }
      }
      if (i > 0) this.sphere(surface, tint, radius * 1.08, points[i]!);
    }
  }

  /** An invisible obstacle. */
  solid(size: Vec, position: Vec, rotation?: Vec) {
    const frame = this.frames.at(-1)!;
    const p = new Vector3(...position).applyMatrix4(frame);
    const q = new Quaternion()
      .setFromRotationMatrix(frame)
      .multiply(new Quaternion().setFromEuler(new Euler(...(rotation ?? [0, 0, 0]))));
    const e = new Euler().setFromQuaternion(q);
    this.colliders.push({
      position: p.toArray(),
      half: [size[0] / 2, size[1] / 2, size[2] / 2],
      rotation: [e.x, e.y, e.z],
    });
  }

  build(): Map<Surface, BufferGeometry> {
    const out = new Map<Surface, BufferGeometry>();
    for (const [surface, list] of this.parts) {
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      merged.computeBoundingSphere();
      out.set(surface, merged);
    }
    this.parts.clear();
    return out;
  }
}

/** Projects the texture along each triangle's main axis, so texel density never changes. */
function worldUv(geometry: BufferGeometry, tile: number) {
  const position = geometry.getAttribute('position') as BufferAttribute;
  const uv = new Float32Array(position.count * 2);
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  for (let i = 0; i < position.count; i += 3) {
    a.fromBufferAttribute(position, i);
    b.fromBufferAttribute(position, i + 1);
    c.fromBufferAttribute(position, i + 2);
    n.subVectors(b, a).cross(v.subVectors(c, a));
    const nx = Math.abs(n.x);
    const ny = Math.abs(n.y);
    const nz = Math.abs(n.z);
    for (const [k, p] of [a, b, c].entries()) {
      const [s, t] = ny >= nx && ny >= nz ? [p.x, p.z] : nx >= nz ? [p.z, p.y] : [p.x, p.y];
      uv[(i + k) * 2] = s / tile;
      uv[(i + k) * 2 + 1] = t / tile;
    }
  }
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
}
