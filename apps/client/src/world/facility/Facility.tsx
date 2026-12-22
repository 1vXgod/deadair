import { useThree } from '@react-three/fiber';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import { useEffect, useMemo } from 'react';
import { PlaneGeometry } from 'three';
import { Dust, Steam } from '../effects/Atmosphere';
import type { QualityPreset } from '../quality';
import { facilityBuilding } from './building';
import { useLanguage } from '../../i18n';
import { decalMaterial, decals, paintMaterial } from './decals';
import { Doors } from './Doors';
import { createEnvironment } from './environment';
import { SEE_THROUGH, type Kit } from './kit';
import { LightRig } from './LightRig';
import { Machines } from './Machines';
import { facilityMaterials } from './materials';
import { Model } from './Model';
import { SIGNS, signTexture, type Sign } from './signs';
import { Stations } from './Stations';
import { Water } from './Water';

/** Boards for signs that hang from a corridor's ceiling, seen from both sides. */
const HANGING = SIGNS.filter((sign) => sign.hanging);
function buildHangers(kit: Kit) {
  for (const { position, turn, size } of HANGING) {
    kit.at([...position], turn, () => {
      const [w, h] = size;
      kit.box('paint', '#23272e', [w + 0.06, h + 0.06, 0.05], [0, 0, -0.03], { bevel: 0.012 });
      for (const s of [-1, 1]) {
        kit.cylinder('steel', '#8b9099', 0.012, 0.5, [s * w * 0.4, h / 2 + 0.25, -0.03], {
          sides: 6,
        });
      }
    });
  }
}

/** Signs glow a little, so that they can be found in the dark. */
const SIGN_GLOW = 0.3;

/** Everything painted or written on walls, in the language of the player. */
function Decals() {
  const language = useLanguage();
  const items = useMemo(
    () => [
      ...decals(language).map((decal, i) => ({
        ...{ position: decal.position, turn: decal.turn },
        geometry: new PlaneGeometry(...decal.size),
        material: decalMaterial(decal, i),
      })),
      ...SIGNS.map((sign: Sign, i) => ({
        ...{ position: sign.position, turn: sign.turn },
        geometry: new PlaneGeometry(...sign.size),
        material: paintMaterial(signTexture(sign, language, i), SIGN_GLOW),
      })),
    ],
    [language],
  );
  useEffect(() => {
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
      <Model build={buildHangers} shadow={false} />
      {items.map(({ position, turn, geometry, material }) => (
        <mesh
          key={position.join()}
          geometry={geometry}
          material={material}
          position={[...position]}
          rotation={[0, turn, 0]}
          receiveShadow
        />
      ))}
    </>
  );
}

/** Everything that makes up the facility except the players. */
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
              castShadow={!SEE_THROUGH.has(surface)}
              receiveShadow
              // Water seen through a grating is behind it.
              renderOrder={surface === 'grate' || surface === 'glass' ? 1 : 0}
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
      <Stations />
      <Doors />
      <Water />
      <LightRig preset={preset} />
      <Steam />
      <Dust count={preset.dust} />
    </>
  );
}
