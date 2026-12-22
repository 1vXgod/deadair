import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { CylinderGeometry, MeshBasicMaterial } from 'three';

const lampGeometry = new CylinderGeometry(0.035, 0.035, 0.03, 12).rotateX(Math.PI / 2);

/** Small indicator lamp whose colour and brightness are decided every frame. */
export function Lamp({
  position,
  color,
  level,
  scale = 1,
}: {
  position: [number, number, number];
  color: string | (() => string);
  level: (time: number) => number;
  scale?: number;
}) {
  const material = useMemo(() => new MeshBasicMaterial({ toneMapped: false }), []);
  useEffect(() => () => material.dispose(), [material]);
  useFrame(({ clock }) => {
    material.color
      .set(typeof color === 'string' ? color : color())
      .multiplyScalar(0.06 + 2.4 * level(clock.elapsedTime));
  });
  return <mesh geometry={lampGeometry} material={material} position={position} scale={scale} />;
}
