import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { Color, ConeGeometry, type Mesh, type ShaderMaterial } from 'three';
import type { TorchPose } from '../net/live-poses';
import { AIR_BEAM_ORDER, airBeamMaterial } from './air-beam';

const LENGTH = 7;
/** Half the opening angle of what can be seen in the air: the bright middle of the light. */
const ANGLE = 0.2;
const cone = new ConeGeometry(LENGTH * Math.tan(ANGLE), LENGTH, 48, 1, true)
  .translate(0, -LENGTH / 2, 0)
  .rotateX(-Math.PI / 2);
const TINT = new Color('#fff1d8').multiplyScalar(0.17);
/** From the glass back towards the body, so that the light never starts inside a wall. */
const BACK = 0.35;

/**
 * The beam of a flashlight in somebody else's hand, starting at its glass along +z. It also works
 * out where the light comes from and where it goes, so that both move with the hand; `Torches`
 * lights up what it points at.
 */
export function TorchBeam({ pose }: { pose: RefObject<TorchPose> }) {
  const mesh = useRef<Mesh>(null);
  const material = useMemo(() => airBeamMaterial(), []);
  useEffect(() => () => material.dispose(), [material]);
  useFrame(() => {
    const beam = mesh.current;
    if (!beam) return;
    const { glow, position, direction } = pose.current;
    beam.updateWorldMatrix(true, false);
    direction.setFromMatrixColumn(beam.matrixWorld, 2).normalize();
    position.setFromMatrixPosition(beam.matrixWorld).addScaledVector(direction, -BACK);
    const { tint } = (beam.material as ShaderMaterial).uniforms;
    (tint!.value as Color).copy(TINT).multiplyScalar(glow);
  });
  return (
    <mesh
      ref={mesh}
      geometry={cone}
      material={material}
      position={[0, 0, 0.158]}
      renderOrder={AIR_BEAM_ORDER}
      dispose={null}
    />
  );
}
