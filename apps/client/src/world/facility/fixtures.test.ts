import { ROOMS, type RoomId } from '@deadair/shared';
import { describe, expect, it } from 'vitest';
import { FIXTURES } from './fixtures';

describe('emergency light', () => {
  it.each(Object.keys(ROOMS) as RoomId[])('is left in a blackout in %s', (room) => {
    const lamps = FIXTURES.filter((f) => f.room === room && f.backup);
    expect(lamps.length).toBeGreaterThan(0);
    for (const lamp of lamps) {
      // Dim next to the light the lamp usually gives, and only ever a lamp that can be seen.
      expect(lamp.backup!).toBeLessThan(lamp.intensity);
      expect(lamp.lens).toBeDefined();
    }
  });
});
