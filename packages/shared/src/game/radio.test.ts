import { describe, expect, it } from 'vitest';
import { RADIO } from './balance.js';
import { ROOMS, roomAt, STATION_SPOTS } from './layout.js';
import { radioQuality, stationCount, stationNear } from './radio.js';
import type { Station } from './state.js';

describe('radio', () => {
  it('is clear until the last of the battery, then breaks up but never disappears', () => {
    expect(radioQuality(RADIO.batterySeconds)).toBe(1);
    expect(radioQuality(RADIO.breakUpSeconds)).toBe(1);
    expect(radioQuality(2)).toBeLessThan(0.7);
    expect(radioQuality(0)).toBeGreaterThan(0);
  });

  it('has fewer charging stations on later levels and none on the last', () => {
    expect([1, 2, 3, 4, 5].map(stationCount)).toEqual([3, 2, 2, 1, 0]);
    expect([0, 6].map(stationCount)).toEqual([3, 0]);
  });
});

describe('charging stations', () => {
  it('hang on a wall of their room, facing into it', () => {
    for (const s of STATION_SPOTS) {
      expect(roomAt(s.x, s.z)).toBe(s.room);
      const r = ROOMS[s.room];
      const front = { x: s.x + Math.sin(s.rotationY), z: s.z + Math.cos(s.rotationY) };
      const wall = Math.min(s.x - r.minX, r.maxX - s.x, s.z - r.minZ, r.maxZ - s.z);
      expect(wall).toBeLessThan(0.5);
      expect(
        Math.min(front.x - r.minX, r.maxX - front.x, front.z - r.minZ, r.maxZ - front.z),
      ).toBeGreaterThan(wall);
      expect(s.y - r.floor).toBeGreaterThan(1);
    }
  });

  it('charge only whoever stands right in front of them', () => {
    const stations: Station[] = [
      { spot: 0, user: '', device: 'radio' },
      { spot: 6, user: '', device: 'radio' },
    ];
    const s = STATION_SPOTS[6]!;
    const near = {
      x: s.x + Math.sin(s.rotationY) * 0.8,
      y: ROOMS[s.room].floor + 0.9,
      z: s.z + Math.cos(s.rotationY) * 0.8,
    };
    expect(stationNear(stations, near)).toBe(stations[1]);
    expect(stationNear([stations[0]!], near)).toBeUndefined();
    expect(stationNear(stations, { x: 0, y: 0.9, z: 0 })).toBeUndefined();
  });
});
