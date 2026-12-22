import { BREATH, freshStamina, restStamina, spendStamina, STAMINA } from '@deadair/shared';
import { describe, expect, it } from 'vitest';
import { breathEffort, BreathPattern, breathVoice, type Breath, type Vitals } from './breath';
import type { BreathClip } from './recordings';

const clip = (id: string, seconds: number): BreathClip => {
  const [voice, way] = id.split('-') as ['man' | 'woman', 'in' | 'out'];
  return { id, voice, inhale: way === 'in', seconds };
};
/** About the same lengths as the real recordings. */
const CLIPS = [
  ...[0.41, 0.42, 0.42, 0.44, 0.84, 0.87, 0.89, 0.96].map((s, i) => clip(`man-in-${i + 1}`, s)),
  ...[0.4, 0.41, 0.42, 0.42, 0.44, 1.22, 1.27, 1.33].map((s, i) => clip(`man-out-${i + 1}`, s)),
  ...[0.46, 0.5, 0.57, 0.63].map((s, i) => clip(`woman-in-${i + 1}`, s)),
  ...[0.41, 0.48, 0.63, 0.79].map((s, i) => clip(`woman-out-${i + 1}`, s)),
];

/** The same numbers every time. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
}

type Heard = Breath & { at: number };

/** Everything heard in `seconds`, at 60 frames per second. */
function listen(pattern: BreathPattern, seconds: number, vitals: (t: number) => Vitals): Heard[] {
  const heard: Heard[] = [];
  for (let i = 0; i < seconds * 60; i++) {
    const breath = pattern.update(1 / 60, vitals(i / 60));
    if (breath) heard.push({ ...breath, at: i / 60 });
  }
  return heard;
}

const RESTED: Vitals = { level: 1, exhausted: false, running: false };
const EMPTY: Vitals = { level: 0, exhausted: true, running: false };
const decibels = (breath: Breath) => 20 * Math.log10(breath.volume);
const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

/** Sprints until empty, then stands still. */
function sprintAndRest(seed: number) {
  const s = freshStamina();
  let emptyAt = 0;
  const heard = listen(new BreathPattern('man', 1, CLIPS, seeded(seed)), 40, (t) => {
    const running = emptyAt === 0;
    if (running) spendStamina(s, 1 / 60 / STAMINA.sprintSeconds);
    else restStamina(s, 1 / 60, true);
    if (s.exhausted && emptyAt === 0) emptyAt = t;
    return { level: s.level, exhausted: s.exhausted, running };
  });
  return { heard, emptyAt };
}

describe('how hard somebody breathes', () => {
  it('follows the stamina and is worst right after running empty', () => {
    expect(breathEffort(1, false)).toBe(0);
    expect(breathEffort(STAMINA.breathBelow, false)).toBe(0);
    expect(breathEffort(0.4, false)).toBeLessThan(breathEffort(0.1, false));
    expect(breathEffort(0, false)).toBeLessThan(1);
    expect(breathEffort(0, true)).toBe(1);
  });

  it('stays heavy until sprinting is possible again', () => {
    expect(breathEffort(0.15, true)).toBeLessThan(1);
    expect(breathEffort(STAMINA.recoverAt, true)).toBeGreaterThan(breathEffort(0, false));
    // Of a team mate the server knows less exactly how empty they are.
    expect(breathEffort(0.2, true, 0.2)).toBe(1);
  });
});

describe('breathing', () => {
  it('is silent when rested', () => {
    const pattern = new BreathPattern('man', 1, CLIPS, seeded(1));
    expect(listen(pattern, 10, () => RESTED)).toHaveLength(0);
    // A short sprint alone doesn't take anyone's breath away.
    expect(listen(pattern, 0.8, () => ({ ...RESTED, level: 0.95, running: true }))).toHaveLength(0);
  });

  it('goes in, out, in, out and never plays the same recording twice in a row', () => {
    for (const voice of ['man', 'woman'] as const) {
      const heard = listen(new BreathPattern(voice, 1, CLIPS, seeded(3)), 200, () => EMPTY);
      expect(heard.length).toBeGreaterThan(300);
      for (const [i, breath] of heard.entries()) {
        expect(breath.clip.voice).toBe(voice);
        expect(breath.clip.inhale).toBe(i % 2 === 0);
        if (i >= 2) expect(breath.clip.id).not.toBe(heard[i - 2]!.clip.id);
      }
      expect(new Set(heard.map((b) => b.clip.id)).size).toBeGreaterThan(6);
    }
  });

  it('varies pitch, volume and timing', () => {
    const heard = listen(new BreathPattern('man', 1, CLIPS, seeded(5)), 60, () => EMPTY).slice(10);
    const out = heard.filter((b) => !b.clip.inhale);
    const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
    expect(spread(out.map((b) => b.rate))).toBeGreaterThan(BREATH.varyPitch);
    expect(spread(out.map((b) => b.rate))).toBeLessThanOrEqual(BREATH.varyPitch * 2);
    expect(spread(out.map(decibels))).toBeGreaterThan(BREATH.varyDecibels);
    const gaps = out.slice(1).map((b, i) => b.at - out[i]!.at);
    expect(spread(gaps)).toBeGreaterThan(0.1);
  });

  it('builds up while sprinting, is heaviest when exhausted and slows down over seconds', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const { heard, emptyAt } = sprintAndRest(seed);
      const during = (from: number, to: number) =>
        heard.filter((b) => !b.clip.inhale && b.at >= from && b.at < to);
      const early = average(during(0, 4.5).map(decibels));
      const late = average(during(emptyAt - 2, emptyAt).map(decibels));
      const worst = average(during(emptyAt + 0.5, emptyAt + 4).map(decibels));
      const after = average(during(emptyAt + 6.5, emptyAt + 10).map(decibels));
      expect(early).toBeLessThan(late - 4);
      expect(late).toBeLessThan(worst);
      expect(after).toBeLessThan(worst - 4);

      // No sudden start and no sudden stop: the first and the last breath are hardly there.
      expect(decibels(heard[0]!)).toBeLessThan(-18);
      expect(decibels(heard.at(-1)!)).toBeLessThan(-18);
      expect(heard.at(-1)!.clip.inhale).toBe(false);
      const over = heard.at(-1)!.at - emptyAt;
      expect(over).toBeGreaterThan(7);
      expect(over).toBeLessThan(20);

      // And no jump from one breath to the next.
      const out = heard.filter((b) => !b.clip.inhale);
      for (const [i, breath] of out.slice(1).entries()) {
        expect(Math.abs(decibels(breath) - decibels(out[i]!))).toBeLessThan(9);
      }

      // It slows down. In the recordings of people out of breath one takes 0.83 to 1.7 seconds.
      const gaps = (list: Heard[]) => average(list.slice(1).map((b, i) => b.at - list[i]!.at));
      const panting = gaps(during(emptyAt, emptyAt + 5));
      expect(panting).toBeGreaterThan(0.8);
      expect(panting).toBeLessThan(1.3);
      expect(gaps(during(emptyAt + 7, emptyAt + 20))).toBeGreaterThan(panting * 1.5);
    }
  });

  it('picks short recordings for panting and long ones for calm breathing', () => {
    const panting = listen(new BreathPattern('man', 1, CLIPS, seeded(7)), 20, () => EMPTY).slice(8);
    const calm = listen(new BreathPattern('man', 1, CLIPS, seeded(7)), 30, () => ({
      ...RESTED,
      level: 0.6,
    }));
    expect(Math.max(...panting.map((b) => b.clip.seconds))).toBeLessThan(0.5);
    expect(Math.min(...calm.map((b) => b.clip.seconds))).toBeGreaterThan(0.8);
  });

  it('stays quiet as long as the recordings are not there', () => {
    expect(listen(new BreathPattern('man', 1, [], seeded(1)), 5, () => EMPTY)).toHaveLength(0);
  });

  it('gives every account a voice of its own that never changes', () => {
    const voices = Array.from({ length: 40 }, (_, i) => breathVoice(`player-${i}`));
    expect(new Set(voices.map((v) => v.voice))).toEqual(new Set(['man', 'woman']));
    expect(new Set(voices.map((v) => v.pitch)).size).toBeGreaterThan(20);
    for (const { pitch } of voices) expect(Math.abs(pitch - 1)).toBeLessThan(0.051);
    expect(breathVoice('player-3')).toEqual(voices[3]);
  });
});
