import { waterHeight } from '@deadair/shared';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { MathUtils, type Mesh, MeshStandardMaterial } from 'three';
import { useGameStore } from '../game-store';
import { facilityTextures } from './textures';
import { waterSurface } from './water-surface';

/**
 * The flood: one flat surface under the whole building, hidden by the upper floors until
 * it rises past them. Two scrolling normal maps and strong reflections do the rest.
 */
export function Water() {
  const mesh = useRef<Mesh>(null);
  const uniforms = useMemo(() => ({ uTime: { value: 0 } }), []);
  const material = useMemo(() => {
    const m = new MeshStandardMaterial({
      color: '#0c2025',
      roughness: 0.09,
      metalness: 0.15,
      transparent: true,
      opacity: 0.84,
      normalMap: facilityTextures().water,
      envMapIntensity: 2.6,
    });
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vWater;')
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvWater = (modelMatrix * vec4(position, 1.0)).xz;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec2 vWater;\nuniform float uTime;',
        )
        .replace(
          '#include <normal_fragment_maps>',
          /* glsl */ `
          vec3 w1 = texture2D(normalMap, vWater * 0.21 + vec2(uTime * 0.021, uTime * 0.013)).xyz * 2.0 - 1.0;
          vec3 w2 = texture2D(normalMap, vWater * 0.47 - vec2(uTime * 0.027, uTime * -0.019)).xyz * 2.0 - 1.0;
          vec3 wn = normalize(vec3(w1.xy + w2.xy * 0.7, 2.6));
          normal = normalize((viewMatrix * vec4(wn.x, wn.z, wn.y, 0.0)).xyz);`,
        )
        .replace(
          '#include <opaque_fragment>',
          /* glsl */ `
          float facing = clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
          diffuseColor.a = mix(0.96, 0.5, facing);
          outgoingLight += vec3(0.02, 0.05, 0.06) * pow(1.0 - facing, 3.0);
          #include <opaque_fragment>`,
        );
    };
    return m;
  }, [uniforms]);
  useEffect(() => () => material.dispose(), [material]);

  useFrame((state, delta) => {
    uniforms.uTime.value = state.clock.elapsedTime;
    const target = waterHeight(useGameStore.getState().view.water);
    // Large jumps (joining, a new round) snap; everything else glides.
    waterSurface.y =
      Math.abs(target - waterSurface.y) > 0.8
        ? target
        : MathUtils.damp(waterSurface.y, target, 1.6, delta);
    if (mesh.current)
      mesh.current.position.y = waterSurface.y + Math.sin(state.clock.elapsedTime * 0.9) * 0.008;
  });
  return (
    <mesh
      ref={mesh}
      rotation={[-Math.PI / 2, 0, 0]}
      position={[7.5, waterSurface.y, 11]}
      material={material}
      receiveShadow
    >
      <planeGeometry args={[78, 55]} />
    </mesh>
  );
}
