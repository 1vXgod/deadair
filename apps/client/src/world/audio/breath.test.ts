import { STAMINA } from '@deadair/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Breathing, breathEffort } from './breath';
import { audio } from './engine';

afterEach(() => vi.restoreAllMocks());

/** The breaths heard during `seconds`, at 60 frames per second. */
function listen(breathing: Breathing, seconds: number, level: number, exhausted: boolean) {
  const breath = vi.spyOn(audio, 'breath').mockImplementation(() => undefined);
  breath.mockClear();
  for (let i = 0; i < seconds * 60; i++) breathing.update(1 / 60, level, exhausted, null);
  return breath.mock.calls.map(([, effort, inhale]) => ({ effort, inhale }));
}

describe('breathing', () => {
  it('gets harder as the stamina drops, and hardest when exhausted', () => {
    expect(breathEffort(1, false)).toBe(0);
    expect(breathEffort(STAMINA.breathBelow, false)).toBe(0);
    expect(breathEffort(0.4, false)).toBeLessThan(breathEffort(0.1, false));
    expect(breathEffort(0.01, false)).toBeLessThan(breathEffort(0.01, true));
  });

  it('is silent when rested, and pants faster than it breathes', () => {
    expect(listen(new Breathing(), 5, 1, false)).toHaveLength(0);
    const calm = listen(new Breathing(), 6, 0.35, false);
    const panting = listen(new Breathing(), 6, 0, true);
    expect(calm.length).toBeGreaterThan(3);
    expect(panting.length).toBeGreaterThan(calm.length * 1.8);
    expect(panting.at(-1)!.effort).toBeGreaterThan(calm.at(-1)!.effort);
    // In, out, in, out.
    expect(panting.slice(0, 4).map((b) => b.inhale)).toEqual([true, false, true, false]);
  });

  it('calms down slowly', () => {
    const breathing = new Breathing();
    listen(breathing, 3, 0, true);
    expect(listen(breathing, 1.5, 1, false).length).toBeGreaterThan(0);
    listen(breathing, 5, 1, false);
    expect(listen(breathing, 3, 1, false)).toHaveLength(0);
  });
});
