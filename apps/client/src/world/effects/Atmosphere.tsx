import { LOWER_FLOOR } from '@deadair/shared';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  type Group,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
} from 'three';
import { facilityTextures, seeded } from '../facility/textures';
import { activeIncident, BURST_PIPE, worldFx } from '../game-store';

/** Dust that drifts around the camera; one draw call, animated in the vertex shader. */
export function Dust({ count }: { count: number }) {
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uFall: { value: 0 } },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        vertexShader: /* glsl */ `
          uniform float uTime; uniform float uFall; attribute float aSeed; varying float vA;
          void main() {
            vec3 p = position + vec3(sin(uTime * .11 + aSeed * 40.), -uTime * (.03 + uFall * .5) , cos(uTime * .09 + aSeed * 31.)) * vec3(.7, 1., .7);
            p = cameraPosition + mod(p - cameraPosition, vec3(14., 6., 14.)) - vec3(7., 3., 7.);
            vec4 mv = viewMatrix * vec4(p, 1.);
            float d = -mv.z;
            vA = smoothstep(.4, 1.6, d) * (1. - smoothstep(4., 7., d)) * (.35 + .65 * fract(aSeed * 91.7));
            gl_PointSize = (4. + 7. * fract(aSeed * 17.3)) / max(d, .5);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          varying float vA;
          void main() {
            float r = length(gl_PointCoord - .5);
            gl_FragColor = vec4(vec3(1., .82, .74) * smoothstep(.5, .1, r) * vA * .16, 1.);
          }`,
      }),
    [],
  );
  const geometry = useMemo(() => {
    const random = seeded(9);
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      positions.set([random() * 14, random() * 6, random() * 14], i * 3);
      seeds[i] = random();
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(positions, 3));
    g.setAttribute('aSeed', new BufferAttribute(seeds, 1));
    return g;
  }, [count]);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  useFrame(({ clock }, delta) => {
    material.uniforms.uTime!.value = clock.elapsedTime;
    const fall = material.uniforms.uFall!;
    fall.value +=
      ((activeIncident('tremor') ? 1 : 0) - (fall.value as number)) * Math.min(1, delta * 3);
  });
  if (count === 0) return null;
  return <points geometry={geometry} material={material} frustumCulled={false} />;
}

interface Vent {
  position: [number, number, number];
  drift: [number, number, number];
  /** Leaks only while a pipe has burst: in an incident, or at the pumps. The others always do. */
  burst?: 'incident' | 'pumps';
}

const VENTS: Vent[] = [
  { position: [16.4, 0.4, -1.5], drift: [0, 0.7, 0.5] },
  { position: [-9.9, 0.3, -8], drift: [0.35, 0.6, 0.2] },
  { position: [21.6, 0.3, -5.6], drift: [0.1, 0.7, 0.35] },
  { position: [-7.6, LOWER_FLOOR + 1.6, 32.2], drift: [0.5, 0.45, -0.2] },
  { position: [10.1, 4.3, -2.8], drift: [-1.6, -0.9, 0.3], burst: 'incident' },
  { position: [-10, 4.4, 2.8], drift: [1.6, -0.9, -0.2], burst: 'incident' },
  { position: [23.2, 3.0, -4], drift: [0.3, 0.6, 1.7], burst: 'incident' },
  { position: [-1.4, 2.5, 16], drift: [1.2, -1, 0.3], burst: 'incident' },
  { position: [BURST_PIPE.x, BURST_PIPE.y, BURST_PIPE.z], drift: [0.5, 1, -1.2], burst: 'pumps' },
  {
    position: [BURST_PIPE.x, BURST_PIPE.y, BURST_PIPE.z],
    drift: [-0.9, 0.5, -0.8],
    burst: 'pumps',
  },
];
const PUFFS = 5;

/** Steam: a few soft sprites per vent. Bursts only show while the incident lasts. */
export function Steam() {
  const group = useRef<Group>(null);
  const sprites = useMemo(
    () =>
      VENTS.flatMap((vent) =>
        Array.from({ length: PUFFS }, (_, k) => {
          const material = new SpriteMaterial({
            map: facilityTextures().smoke,
            color: '#a7acb8',
            transparent: true,
            depthWrite: false,
            opacity: 0,
          });
          return { vent, k, sprite: new Sprite(material) };
        }),
      ),
    [],
  );
  useEffect(() => () => sprites.forEach(({ sprite }) => sprite.material.dispose()), [sprites]);
  useFrame(({ clock }) => {
    const bursting = {
      incident: activeIncident('steam'),
      pumps: performance.now() < worldFx.burstUntil,
    };
    for (const { vent, k, sprite } of sprites) {
      sprite.visible = !vent.burst || bursting[vent.burst];
      if (!sprite.visible) continue;
      const life = (clock.elapsedTime * (vent.burst ? 0.9 : 0.24) + k / PUFFS) % 1;
      const reach = vent.burst ? 1.9 : 1.5;
      sprite.position.set(
        vent.position[0] + vent.drift[0] * life * reach,
        vent.position[1] + vent.drift[1] * life * reach,
        vent.position[2] + vent.drift[2] * life * reach,
      );
      sprite.scale.setScalar(0.3 + life * (vent.burst ? 2.2 : 1.4));
      sprite.material.opacity = Math.sin(life * Math.PI) * (vent.burst ? 0.5 : 0.16);
      sprite.material.rotation = k * 1.3 + clock.elapsedTime * 0.1;
    }
  });
  return (
    <group ref={group}>
      {sprites.map(({ sprite }) => (
        <primitive key={sprite.uuid} object={sprite} />
      ))}
    </group>
  );
}
