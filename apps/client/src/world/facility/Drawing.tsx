import { useEffect, useMemo } from 'react';
import type { Texture } from 'three';
import { decalMaterial, type Decal } from './decals';

/** White paper would burn out next to a lamp. This keeps everything on it readable. */
const PAPER = '#9a9a9a';

interface Place {
  position?: [number, number, number];
  rotation?: [number, number, number];
}

/** Something drawn on a flat piece of a wall or a machine. Its texture goes when it goes. */
export function Drawing({
  map,
  size: [width, height],
  glow = 0,
  lit = false,
  round = false,
  ...place
}: Place & {
  map: Texture;
  /** Metres. */
  size: readonly [number, number];
  /** How much of it can be seen in the dark. */
  glow?: number;
  /** A screen, with light of its own. */
  lit?: boolean;
  round?: boolean;
}) {
  useEffect(() => () => map.dispose(), [map]);
  return (
    <mesh {...place} receiveShadow={!lit}>
      {round ? <circleGeometry args={[width / 2, 48]} /> : <planeGeometry args={[width, height]} />}
      {lit ? (
        <meshBasicMaterial map={map} toneMapped={false} />
      ) : (
        <meshStandardMaterial
          map={map}
          color={PAPER}
          roughness={0.75}
          emissive="#ffffff"
          emissiveMap={map}
          emissiveIntensity={glow}
        />
      )}
    </mesh>
  );
}

/** A small plate with a word on it. */
export function Plate({
  text,
  size,
  color = '#b4b8c0',
  plate = '#23272e',
  ...place
}: Place & Pick<Decal, 'text' | 'size'> & { color?: string; plate?: string }) {
  const [width, height] = size;
  const material = useMemo(
    () =>
      decalMaterial(
        { text, size: [width, height], color, plate, position: [0, 0, 0], turn: 0 },
        60,
      ),
    [text, width, height, color, plate],
  );
  useEffect(
    () => () => {
      material.map?.dispose();
      material.dispose();
    },
    [material],
  );
  return (
    <mesh {...place} material={material}>
      <planeGeometry args={[width, height]} />
    </mesh>
  );
}
