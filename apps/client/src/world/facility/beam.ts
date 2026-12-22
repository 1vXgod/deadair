import { FLASHLIGHT } from '@deadair/shared';
import { Object3D, ShaderChunk, SpotLight } from 'three';

/**
 * The light of a flashlight. By the laws of physics a wall half a metre away gets thirty-six
 * times the light of one at three metres. An eye adapts to that; our picture would just be white.
 * So flashlights fall off in their own way: never brighter than a limit, a little dimmer right in
 * front of the glass, and then fading with the distance. It is worked out for every pixel, so a
 * crate at the edge of the beam doesn't burn out while the light rests on the far wall.
 */

/** Light at so many metres: 1 is `FLASHLIGHT.brightness`. The shader below does the same. */
export function falloff(metres: number): number {
  const { nearShare, nearMetres, halfMetres, reach } = FLASHLIGHT;
  const t = Math.min(1, metres / nearMetres);
  const near = nearShare + (1 - nearShare) * t * t * (3 - 2 * t);
  const end = Math.max(0, 1 - (metres / reach) ** 4) ** 2;
  return (near * end) / (1 + (metres / halfMetres) ** 2);
}

/** A light's `decay` can't be negative, so this marks a flashlight for the shaders. */
const FLASHLIGHT_DECAY = -1;

const glsl = (value: number) => value.toFixed(4);
const DISTANCE = 'const in float decayExponent ) {';
const CONE = 'getSpotAttenuation( spotLight.coneCos, spotLight.penumbraCos, angleCos )';
const middle = FLASHLIGHT.angle * (1 - FLASHLIGHT.softEdge);
/** Runs when this file is loaded, before anything is drawn with these shaders. */
ShaderChunk.lights_pars_begin = ShaderChunk.lights_pars_begin
  .replace(
    CONE,
    /* glsl */ `spotLight.decay < 0.0
      ? mix( smoothstep( ${glsl(Math.cos(FLASHLIGHT.angle))}, ${glsl(Math.cos(middle))}, angleCos ), smoothstep( spotLight.coneCos, 1.0, angleCos ), ${glsl(FLASHLIGHT.spill)} )
      : ${CONE}`,
  )
  .replace(
    DISTANCE,
    /* glsl */ `${DISTANCE}
  if ( decayExponent < 0.0 ) {
    float dimming = mix( ${glsl(FLASHLIGHT.nearShare)}, 1.0, smoothstep( 0.0, ${glsl(FLASHLIGHT.nearMetres)}, lightDistance ) );
    float tail = pow2( saturate( 1.0 - pow4( lightDistance / cutoffDistance ) ) );
    return dimming * tail / ( 1.0 + pow2( lightDistance / ${glsl(FLASHLIGHT.halfMetres)} ) );
  }`,
  );

/** A flashlight that is off: turn up `intensity` to at most `FLASHLIGHT.brightness`. */
export function createBeam(): { light: SpotLight; target: Object3D } {
  const { reach, spillAngle } = FLASHLIGHT;
  const light = new SpotLight('#fff1d8', 0, reach, spillAngle, 1, FLASHLIGHT_DECAY);
  const target = new Object3D();
  light.target = target;
  return { light, target };
}

const LOW = FLASHLIGHT.lowSeconds / FLASHLIGHT.batterySeconds;
/** Seconds. It can only cut out in every other one of these, so never three times a second. */
const FLICKER_STEP = 0.18;

function chance(n: number): number {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * How strongly a flashlight shines with so much left in its battery (0…1): steady, and near the
 * end weaker and less and less reliable. `seed` keeps two of them from flickering together;
 * `calm` leaves the flickering out.
 */
export function glow(battery: number, time: number, seed = 0, calm = false): number {
  if (battery <= 0) return 0;
  if (battery >= LOW) return 1;
  const end = 1 - battery / LOW;
  const weaker = 1 - (1 - FLASHLIGHT.lastGlow) * end;
  if (calm) return weaker;
  const at = time / FLICKER_STEP + seed * 97;
  const step = Math.floor(at);
  if (step % 2 !== 0 || chance(step) > 0.15 + 0.7 * end) return weaker;
  // A loose contact: down and up again within a tenth of a second.
  const edge = Math.min(1, 5 * Math.min(at - step, step + 1 - at));
  return weaker * (1 - edge * (0.35 + 0.6 * chance(step + 0.5)));
}
