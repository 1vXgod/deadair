import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { HalfFloatType, Vector2, WebGLRenderTarget } from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { QualityPreset } from '../quality';

/** Final look: slight contrast curve, vignette, film grain, and a red pulse when hurt. */
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime; varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 c = vUv - 0.5;
      float r = dot(c, c);
      vec3 col;
      col.r = texture2D(tDiffuse, vUv - c * r * 0.006).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv + c * r * 0.006).b;
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.35);
      col += vec3(0.004, 0.007, 0.014);
      col *= 1.0 - smoothstep(0.14, 0.62, r) * 0.55;
      col += (hash(vUv * 913.0 + fract(uTime)) - 0.5) * 0.022;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

/** Uses three.js's own passes, so there is no extra dependency. Skipped on low quality. */
export function PostFX({ preset }: { preset: QualityPreset }) {
  const { gl, scene, camera, size } = useThree();
  const dpr = useThree((s) => s.viewport.dpr);
  const chain = useMemo(() => {
    const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: preset.samples });
    const composer = new EffectComposer(gl, target);
    composer.addPass(new RenderPass(scene, camera));
    if (preset.ambientOcclusion) {
      const ao = new GTAOPass(scene, camera, 1, 1);
      ao.updateGtaoMaterial({
        radius: 0.55,
        distanceExponent: 1.4,
        thickness: 1.2,
        scale: 1.25,
        samples: 10,
        screenSpaceRadius: false,
      });
      ao.blendIntensity = 1;
      composer.addPass(ao);
    }
    composer.addPass(new UnrealBloomPass(new Vector2(1, 1), 0.42, 0.55, 0.92));
    composer.addPass(new OutputPass());
    const grade = new ShaderPass(GradeShader);
    composer.addPass(grade);
    return { composer, grade, target };
  }, [gl, scene, camera, preset]);
  useEffect(() => {
    chain.composer.setPixelRatio(dpr);
    chain.composer.setSize(size.width, size.height);
  }, [chain, size, dpr]);
  useEffect(
    () => () => {
      for (const pass of chain.composer.passes) pass.dispose();
      chain.composer.dispose();
      chain.target.dispose();
    },
    [chain],
  );
  // Priority 1 takes over rendering from React Three Fiber.
  useFrame((state, delta) => {
    chain.grade.uniforms.uTime!.value = state.clock.elapsedTime % 10;
    chain.composer.render(delta);
  }, 1);
  return null;
}
