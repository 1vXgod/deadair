import { LOUDNESS } from '@deadair/shared';
import { describe, expect, it } from 'vitest';
import { FIRST_BASELINE, loudness, LoudnessMeter } from './loudness';

const TICK = 0.05;
const { whisper, normal, shout } = LOUDNESS;

/** Which of the levels in the balance file this is closest to. */
function kind(level: number) {
  if (level === 0) return 'silent';
  const kinds = Object.entries(LOUDNESS);
  return kinds.toSorted(
    ([, a], [, b]) => Math.abs(a.level - level) - Math.abs(b.level - level),
  )[0]![0];
}

/** Talks for a while: syllables around `db` with short gaps. Returns how the last second was. */
function talk(meter: LoudnessMeter, db: number, seconds: number): number {
  const levels: number[] = [];
  for (let t = 0; t < seconds; t += TICK) {
    const syllable = Math.sin(t * Math.PI * 2 * 4) > -0.6;
    levels.push(meter.push(syllable ? db + Math.sin(t * 9) * 2 : db - 25, TICK));
  }
  const last = levels.slice(-1 / TICK);
  return last.reduce((a, b) => a + b) / last.length;
}
function quiet(meter: LoudnessMeter, seconds: number, db = -72): number {
  let level = 1;
  for (let t = 0; t < seconds; t += TICK) level = meter.push(db, TICK);
  return level;
}

describe('LoudnessMeter', () => {
  it('is silent in a quiet room and shortly after the last word', () => {
    const meter = new LoudnessMeter();
    expect(quiet(meter, 2)).toBe(0);
    expect(talk(meter, -35, 3)).toBeGreaterThan(0);
    // A pause for breath is not silence yet.
    expect(quiet(meter, 0.2)).toBeGreaterThan(0);
    expect(quiet(meter, 0.6)).toBe(0);
  });

  it.each([-52, -38, -22])('learns what is normal on a microphone that gives %d dB', (db) => {
    const meter = new LoudnessMeter();
    quiet(meter, 1, db - 38);
    expect(kind(talk(meter, db, 8))).toBe('normal');
    expect(Math.abs(meter.baseline - db)).toBeLessThan(4);
  });

  it('tells a whisper and a shout from normal speech, and still does so minutes later', () => {
    const meter = new LoudnessMeter();
    quiet(meter, 1);
    talk(meter, -36, 10);
    expect(kind(talk(meter, -36 + whisper.db, 4))).toBe('whisper');
    talk(meter, -36, 3);
    expect(kind(talk(meter, -36 + shout.db, 4))).toBe('shout');
    // Half a minute of shouting is still shouting.
    expect(kind(talk(meter, -36 + shout.db, 30))).toBe('shout');
    expect(kind(talk(meter, -36, 4))).toBe('normal');
  });

  it('is not fooled by a loud fan', () => {
    const meter = new LoudnessMeter(-30);
    quiet(meter, 30, -46);
    expect(quiet(meter, 1, -46)).toBe(0);
    expect(talk(meter, -30, 2)).toBeGreaterThan(0);
  });

  it('evens out microphones, but never by an absurd amount', () => {
    expect(new LoudnessMeter(-20).gainDb).toBeCloseTo(0);
    expect(new LoudnessMeter(-32).gainDb).toBeCloseTo(12);
    expect(new LoudnessMeter(-90).gainDb).toBeLessThanOrEqual(24);
    expect(new LoudnessMeter(0).gainDb).toBeGreaterThanOrEqual(-10);
    expect(new LoudnessMeter().baseline).toBe(FIRST_BASELINE);
  });

  it('survives digital silence', () => {
    const meter = new LoudnessMeter();
    expect(meter.push(-Infinity, TICK)).toBe(0);
    expect(meter.push(Number.NaN, TICK)).toBe(0);
    expect(Number.isFinite(meter.baseline)).toBe(true);
  });
});

it('maps decibels to the levels of the balance file', () => {
  expect(loudness(whisper.db - 20)).toBe(whisper.level);
  expect(loudness(normal.db)).toBe(normal.level);
  expect(loudness(shout.db + 20)).toBe(shout.level);
  expect(loudness(6)).toBeGreaterThan(loudness(2));
});
