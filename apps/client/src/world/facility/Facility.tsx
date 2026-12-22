import { useThree } from '@react-three/fiber';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import { useEffect, useMemo } from 'react';
import { MeshStandardMaterial, PlaneGeometry } from 'three';
import { Dust, Steam } from '../effects/Atmosphere';
import type { QualityPreset } from '../quality';
import { facilityBuilding } from './building';
import { DECALS, decalTexture } from './decals';
import { Doors } from './Doors';
import { createEnvironment } from './environment';
import { LightRig } from './LightRig';
import { Machines } from './Machines';
import { facilityMaterials } from './materials';
import { Water } from './Water';

function Decals() {
  const items = useMemo(
    () =>
      DECALS.map((decal, i) => ({
        decal,
        geometry: new PlaneGeometry(...decal.size),
        material: new MeshStandardMaterial({
          map: decalTexture(decal, i),
          transparent: true,
          opacity: decal.opacity ?? 1,
          roughness: 0.75,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
          // Signs stay readable in the dark.
          ...(decal.plate ? { emissive: '#ffffff', emissiveIntensity: 0.22 } : {}),
        }),
      })),
    [],
  );
  useEffect(() => {
    for (const { decal, material } of items) if (decal.plate) material.emissiveMap = material.map;
    return () => {
      for (const { geometry, material } of items) {
        geometry.dispose();
        material.map?.dispose();
        material.dispose();
      }
    };
  }, [items]);
  return (
    <>
      {items.map(({ decal, geometry, material }) => (
        <mesh
          key={decal.text + decal.position.join()}
          geometry={geometry}
          material={material}
          position={[...decal.position]}
          rotation={[0, decal.turn, 0]}
          receiveShadow
        />
      ))}
    </>
  );
}

/** Everything that makes up Sector B except the players. */
export function Facility({ preset }: { preset: QualityPreset }) {
  const building = facilityBuilding();
  const materials = facilityMaterials();
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const environment = createEnvironment(gl);
    scene.environment = environment.texture;
    scene.environmentIntensity = 0.55;
    return () => {
      scene.environment = null;
      environment.dispose();
    };
  }, [gl, scene]);
  return (
    <>
      {building.rooms.map((room) => (
        <group key={room.id} name={room.id}>
          {room.meshes.map(([surface, geometry]) => (
            <mesh
              key={surface}
              geometry={geometry}
              material={materials[surface]}
              castShadow={surface !== 'glow'}
              receiveShadow
            />
          ))}
        </group>
      ))}
      <RigidBody type="fixed" colliders={false}>
        {building.colliders.map((c, i) => (
          <CuboidCollider
            key={i}
            args={[...c.half]}
            position={[...c.position]}
            rotation={[...(c.rotation ?? [0, 0, 0])]}
          />
        ))}
      </RigidBody>
      <Decals />
      <Machines />
      <Doors />
      <Water />
      <LightRig preset={preset} />
      <Steam />
      <Dust count={preset.dust} />
    </>
  );
}
