import type { BufferGeometry } from 'three';
import { Kit, type Surface } from './kit';
import { facilityMaterials } from './materials';

type Builder = (kit: Kit) => void;

/** Builders are module-level functions, so each model is built once and shared. */
const models = new Map<Builder, [Surface, BufferGeometry][]>();

function modelParts(build: Builder) {
  let parts = models.get(build);
  if (!parts) {
    const kit = new Kit();
    build(kit);
    parts = [...kit.build()];
    models.set(build, parts);
  }
  return parts;
}

/** A small prop made with the same kit and materials as the building. */
export function Model({ build, shadow = true }: { build: Builder; shadow?: boolean }) {
  const materials = facilityMaterials();
  return (
    <>
      {modelParts(build).map(([surface, geometry]) => (
        // Shared between instances: never disposed with one of them.
        <mesh
          key={surface}
          dispose={null}
          geometry={geometry}
          material={materials[surface]}
          castShadow={shadow && surface !== 'glow'}
          receiveShadow
        />
      ))}
    </>
  );
}
