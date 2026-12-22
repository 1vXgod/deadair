import { FLASHLIGHT } from '@deadair/shared';
import { ShaderChunk } from 'three';
import { describe, expect, it } from 'vitest';
import { createBeam, falloff, glow } from './beam';

const steps = (from: number, to: number, count: number) =>
  Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);

describe('the light of a flashlight on a surface', () => {
  it('never gets brighter than its limit, however close the surface is', () => {
    for (const metres of steps(0, 40, 800)) {
      expect(falloff(metres)).toBeGreaterThanOrEqual(0);
      expect(falloff(metres)).toBeLessThanOrEqual(1);
    }
  });

  it('dims smoothly towards the glass and is still good to read by at half a metre', () => {
    const near = steps(0, 1.5, 60).map(falloff);
    for (const [i, light] of near.entries()) if (i > 0) expect(light).toBeGreaterThan(near[i - 1]!);
    expect(falloff(0)).toBeCloseTo(FLASHLIGHT.nearShare);
    expect(falloff(0.5)).toBeGreaterThan(0.75);
    // No visible edge: a step of two centimetres is never more than one percent.
    const all = steps(0, 30, 1500).map(falloff);
    for (const [i, light] of all.entries()) {
      if (i > 0) expect(Math.abs(light - all[i - 1]!)).toBeLessThan(0.01);
    }
  });

  it('reaches across a room and ends within its reach', () => {
    expect(falloff(10)).toBeGreaterThan(0.5);
    expect(falloff(18)).toBeGreaterThan(0.15);
    expect(falloff(FLASHLIGHT.reach)).toBe(0);
    const far = steps(FLASHLIGHT.nearMetres, FLASHLIGHT.reach, 100).map(falloff);
    for (const [i, light] of far.entries()) if (i > 0) expect(light).toBeLessThan(far[i - 1]!);
  });

  it('leaves white paper below the point where the picture starts to glow', () => {
    // Paint and paper throw back at most about 85 % of the light; 0.92 is the bloom threshold.
    expect((FLASHLIGHT.brightness * 0.85) / Math.PI).toBeLessThan(0.92 * 0.85);
  });

  it('has its own rule in the shaders, for its own lights only', () => {
    expect(ShaderChunk.lights_pars_begin).toContain('if ( decayExponent < 0.0 ) {');
    expect(ShaderChunk.lights_pars_begin).toContain('spotLight.decay < 0.0');
    const { light, target } = createBeam();
    expect(light.decay).toBeLessThan(0);
    expect(light.intensity).toBe(0);
    expect(light.target).toBe(target);
  });
});

describe('a flashlight near the end of its battery', () => {
  const low = FLASHLIGHT.lowSeconds / FLASHLIGHT.batterySeconds;
  const film = (battery: number, seed = 0, calm = false) =>
    steps(0, 60, 60 * 60).map((t) => glow(battery, t, seed, calm));

  it('shines steadily until then and not at all when it is empty', () => {
    expect(new Set(film(1))).toEqual(new Set([1]));
    expect(new Set(film(low))).toEqual(new Set([1]));
    expect(new Set(film(0))).toEqual(new Set([0]));
  });

  it('gets weaker and cuts out more and more often', () => {
    const dips = (battery: number) => {
      const light = film(battery);
      const usual = Math.max(...light);
      return light.filter((x, i) => x < usual * 0.8 && light[i - 1]! >= usual * 0.8).length;
    };
    expect(Math.max(...film(low / 2))).toBeLessThan(1);
    expect(Math.max(...film(0.001))).toBeCloseTo(FLASHLIGHT.lastGlow, 1);
    expect(Math.min(...film(0.001))).toBeGreaterThan(0);
    expect(dips(low * 0.95)).toBeGreaterThan(3);
    expect(dips(0.005)).toBeGreaterThan(2 * dips(low * 0.95));
  });

  it('never flashes three times within a second', () => {
    for (const seed of [0, 0.3, 0.77]) {
      const light = film(0.004, seed);
      const usual = Math.max(...light);
      const at = light.flatMap((x, i) =>
        x < usual * 0.9 && (light[i - 1] ?? 1) >= usual * 0.9 ? [i / 60] : [],
      );
      expect(at.length).toBeGreaterThan(20);
      for (const [i, time] of at.entries()) {
        if (i >= 3) expect(time - at[i - 3]!).toBeGreaterThan(1);
      }
    }
  });

  it('does not flicker for players who asked for less motion', () => {
    expect(new Set(film(low / 3, 0, true)).size).toBe(1);
  });

  it('flickers differently for everyone', () => {
    expect(film(0.01, 0.2)).not.toEqual(film(0.01, 0.6));
  });
});
