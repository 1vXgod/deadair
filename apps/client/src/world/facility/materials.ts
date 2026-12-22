import { MeshBasicMaterial, MeshStandardMaterial, Vector2, type Material } from 'three';
import type { Surface } from './kit';
import { facilityTextures } from './textures';

export type FacilityMaterials = Record<Surface, Material>;

let cached: FacilityMaterials | null = null;

/** One shared material per surface; colour variation comes from vertex colours. */
export function facilityMaterials(): FacilityMaterials {
  if (cached) return cached;
  const t = facilityTextures();
  const standard = (
    maps: ReturnType<typeof facilityTextures>['wall'],
    normal: number,
    rest: ConstructorParameters<typeof MeshStandardMaterial>[0],
  ) =>
    new MeshStandardMaterial({
      ...maps,
      normalScale: new Vector2(normal, normal),
      vertexColors: true,
      ...rest,
    });
  cached = {
    wall: standard(t.wall, 0.8, { roughness: 1, metalness: 0, envMapIntensity: 0.5 }),
    floor: standard(t.floor, 0.55, { roughness: 1, metalness: 0.12, envMapIntensity: 1.6 }),
    paint: standard(t.metal, 0.5, { roughness: 0.62, metalness: 0.2, envMapIntensity: 0.9 }),
    steel: standard(t.metal, 0.6, { roughness: 0.5, metalness: 0.82, envMapIntensity: 1.3 }),
    tread: standard(t.tread, 0.9, { roughness: 0.9, metalness: 0.7, envMapIntensity: 1.1 }),
    hazard: new MeshStandardMaterial({
      map: t.hazard,
      roughness: 0.65,
      metalness: 0.1,
      vertexColors: true,
    }),
    dark: new MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.1 }),
    glow: new MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
  };
  return cached;
}
