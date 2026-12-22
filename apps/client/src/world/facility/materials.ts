import {
  DoubleSide,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Vector2,
  type Material,
  type Texture,
} from 'three';
import type { Surface } from './kit';
import { facilityTextures } from './textures';

export type FacilityMaterials = Record<Surface, Material>;

/** The flatter you look along a grating, the more its bars close up. */
function grating(map: Texture): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    map,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    roughness: 0.6,
    metalness: 0.6,
    envMapIntensity: 1.1,
  });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      /* glsl */ `#include <map_fragment>
      float along = 1.0 - abs(dot(normalize(vViewPosition), normalize(vNormal)));
      diffuseColor.a = mix(diffuseColor.a, 1.0, smoothstep(0.5, 0.96, along) * 0.9);`,
    );
  };
  return material;
}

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
    grate: grating(t.grate),
    glass: new MeshStandardMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      opacity: 0.22,
      roughness: 0.12,
      metalness: 0.1,
      envMapIntensity: 2,
    }),
  };
  return cached;
}
