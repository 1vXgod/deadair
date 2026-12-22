import { LOUDNESS } from '@deadair/shared';

/** What a microphone gives for ordinary speech before it has been listened to for a while. */
export const FIRST_BASELINE = -36;
/** Ordinary speech is sent at this level, whatever the microphone. */
const TARGET = -20;
const GAIN_MIN = -8;
const GAIN_MAX = 24;
/** Seconds of speech after which the baseline only drifts. */
const LEARNING = 5;
/** Speech pauses shorter than this do not count as silence. */
const HANG = 0.3;

const { whisper, normal, shout } = LOUDNESS;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
/** Share of the way to a new value after `seconds` with this time constant. */
const step = (seconds: number, constant: number) => 1 - Math.exp(-seconds / constant);

/**
 * Tells how loud someone talks compared with how they usually talk, so a whisper is a whisper
 * on every microphone. Pure numbers: level in dBFS in, loudness from 0 (silent) to 1 out,
 * where 0.5 is ordinary speech.
 */
export class LoudnessMeter {
  /** dBFS of this player's ordinary speech on this microphone. */
  baseline: number;
  /** 0 while silent. */
  level = 0;
  private noise = -75;
  private envelope = -90;
  private spoken: number;
  private quietFor = Infinity;

  constructor(baseline?: number) {
    this.baseline = baseline ?? FIRST_BASELINE;
    this.spoken = baseline === undefined ? 0 : LEARNING;
  }

  /** dB to add so that ordinary speech arrives at the same volume from every microphone. */
  get gainDb(): number {
    return clamp(TARGET - this.baseline, GAIN_MIN, GAIN_MAX);
  }

  push(input: number, seconds: number): number {
    const db = Math.max(-90, Number.isFinite(input) ? input : -90);
    // Background noise: found at once in a pause, creeps up only slowly.
    this.noise += (db - this.noise) * step(seconds, db < this.noise ? 0.25 : 14);
    this.noise = clamp(this.noise, -90, -40);
    this.envelope += (db - this.envelope) * step(seconds, db > this.envelope ? 0.04 : 0.35);

    const voiced = db > Math.max(this.noise + 9, this.baseline - 24);
    this.quietFor = voiced ? 0 : this.quietFor + seconds;
    if (this.quietFor > HANG) return (this.level = 0);

    const relative = this.envelope - this.baseline;
    // Only the syllables count, not the gaps between them.
    if (voiced && db > this.envelope - 4) {
      const learning = this.spoken < LEARNING;
      this.spoken += seconds;
      // A shout or a whisper hardly moves what counts as ordinary.
      const constant = learning ? 1.2 : Math.abs(relative) < 6 ? 40 : 150;
      this.baseline = clamp(this.baseline + relative * step(seconds, constant), -62, -10);
    }
    this.level = loudness(this.envelope - this.baseline);
    return this.level;
  }
}

/** dB above or below ordinary speech → 0…1, using the levels of the balance file. */
export function loudness(db: number): number {
  const [from, to] = db < normal.db ? [whisper, normal] : [normal, shout];
  const t = clamp((db - from.db) / (to.db - from.db), 0, 1);
  return from.level + (to.level - from.level) * t;
}
