import { AdditiveBlending, Color, DoubleSide, ShaderMaterial } from 'three';

/**
 * Light that can be seen in the dusty air, for a cone with its tip at the lamp: brightest there,
 * fading out along the way, and without a visible edge. A single mesh takes its colour from
 * `tint`; instances each have their own.
 */
export function airBeamMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { tint: { value: new Color('#fff') } },
    vertexShader: /* glsl */ `
      uniform vec3 tint;
      varying float vAlong; varying vec3 vTint; varying vec3 vN; varying vec3 vV;
      void main() {
        vAlong = uv.y; vTint = tint;
        vec4 at = vec4(position, 1.0); vec3 n = normal;
        #ifdef USE_INSTANCING
          at = instanceMatrix * at; n = mat3(instanceMatrix) * n; vTint *= instanceColor;
        #endif
        vec4 mv = modelViewMatrix * at;
        vN = normalize(normalMatrix * n);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlong; varying vec3 vTint; varying vec3 vN; varying vec3 vV;
      void main() {
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);
        gl_FragColor = vec4(vTint * edge * vAlong * vAlong, 1.0);
        #ifdef TONE_MAPPING
          // Low quality draws straight to the screen, where the same amount adds less.
          gl_FragColor.rgb *= 1.8;
        #endif
      }`,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
  });
}

/** Drawn after everything else that is see-through. */
export const AIR_BEAM_ORDER = 5;
