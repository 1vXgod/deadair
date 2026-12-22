import { floorHeight, ROUTE_POINTS, ROUTES, route, type RoutePoint } from '@deadair/shared';
import { describe, expect, it } from 'vitest';
import { obstacles } from '../../test/walkable';

const blocked = obstacles();
const POINTS = Object.keys(ROUTE_POINTS) as RoutePoint[];

describe('the ways of the test players', () => {
  it.each(ROUTES.map(([a, b]) => [a, b] as const))('%s to %s is free of furniture', (a, b) => {
    const [from, to] = [ROUTE_POINTS[a], ROUTE_POINTS[b]];
    const steps = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 0.1);
    let feet = from[2];
    for (let i = 0; i <= steps; i++) {
      const x = from[0] + ((to[0] - from[0]) * i) / steps;
      const z = from[1] + ((to[1] - from[1]) * i) / steps;
      feet = floorHeight(x, z, feet);
      expect(blocked(x, z, feet), `${x.toFixed(1)}, ${z.toFixed(1)}`).toBe(false);
    }
    expect(feet).toBeCloseTo(to[2], 1);
  });

  it('connects every place with every other', () => {
    for (const from of POINTS) {
      for (const to of POINTS) {
        const way = route(from, to);
        expect(way.at(-1)?.to, `${from} to ${to}`).toBe(from === to ? undefined : to);
      }
    }
  });
});
