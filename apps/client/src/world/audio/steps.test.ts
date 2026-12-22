import { groundAt, LOWER_FLOOR, STAIRWELL, STEPS, UPPER_FLOOR } from '@deadair/shared';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { StepPicker, surfaceOf, type StepKind } from './steps';

const files = readdirSync(join(import.meta.dirname, 'recordings')).map((f) => f.slice(0, -4));
const ids = (kind: StepKind) => files.filter((id) => id.replace(/-\d+$/, '') === kind);
const KINDS: StepKind[] = [
  ...([
    'stairs',
    'grate',
    'concrete',
    'water',
    'rung',
    'grab',
    'land-floor',
    'land-metal',
  ] as const),
];

describe('steps', () => {
  it('has at least six recordings of everything, eight for stairs and ladder', () => {
    for (const kind of KINDS) expect(ids(kind).length, kind).toBeGreaterThanOrEqual(6);
    for (const kind of ['stairs', 'rung', 'grab'] as const) {
      expect(ids(kind).length, kind).toBeGreaterThanOrEqual(8);
    }
    expect(ids('creak').length).toBeGreaterThan(1);
  });

  it('never plays one of the last three again, and uses all of them', () => {
    for (const kind of KINDS) {
      const picker = new StepPicker(1, ids);
      const heard = Array.from({ length: 400 }, () => picker.next(kind, STEPS.walk)!.id);
      for (const [i, id] of heard.entries()) {
        expect(heard.slice(Math.max(0, i - STEPS.remember), i)).not.toContain(id);
      }
      expect(new Set(heard).size).toBe(ids(kind).length);
    }
  });

  it('manages with one recording, and with none', () => {
    const one = new StepPicker(1, () => ['stairs-1']);
    expect(one.next('stairs', STEPS.walk)!.id).toBe('stairs-1');
    expect(one.next('stairs', STEPS.walk)!.id).toBe('stairs-1');
    expect(new StepPicker(1, () => []).next('stairs', STEPS.walk)).toBeNull();
  });

  it('changes pitch and volume a little, and sprinting is always heavier than walking', () => {
    const picker = new StepPicker(1.02, ids);
    const many = (gait: 'walk' | 'run') =>
      Array.from({ length: 200 }, () => picker.next('stairs', STEPS[gait])!);
    const [walk, run] = [many('walk'), many('run')];
    for (const { rate } of [...walk, ...run]) {
      expect(Math.abs(rate / 1.02 - 1)).toBeLessThanOrEqual(STEPS.varyPitch + 1e-9);
    }
    expect(new Set(walk.map((s) => s.rate)).size).toBeGreaterThan(100);
    const loudest = Math.max(...walk.map((s) => s.volume));
    expect(Math.min(...run.map((s) => s.volume))).toBeGreaterThan(loudest);
    expect(Math.min(...run.map((s) => s.cutoff))).toBeGreaterThan(
      Math.max(...walk.map((s) => s.cutoff)),
    );
  });

  it('tells the surfaces apart', () => {
    const under = (x: number, z: number, feet: number, depth = 0) =>
      surfaceOf(groundAt(x, z, feet, 0.3), depth);
    expect(under(5, 4, 0)).toBe('concrete');
    expect(under(39, -6.5, 1.3)).toBe('stairs');
    expect(under(43, -5, STAIRWELL.landing)).toBe('stairs');
    expect(under(20, 2, UPPER_FLOOR)).toBe('grate');
    expect(under(21, 25, LOWER_FLOOR)).toBe('concrete');
    expect(under(0, 28, LOWER_FLOOR, 0.3)).toBe('water');
  });
});
