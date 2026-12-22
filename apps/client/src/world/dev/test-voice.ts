/**
 * A made-up voice for the test page: a buzzing throat behind three moving resonances, with
 * syllables, hisses and pauses. It says nothing, but the ear places it like speech.
 */
export function madeUpVoice(context: BaseAudioContext): AudioBuffer {
  const rate = context.sampleRate;
  const seconds = 6;
  const buffer = context.createBuffer(1, rate * seconds, rate);
  const out = buffer.getChannelData(0);
  // First three formants of a, e, i, o, u.
  const vowels = [
    [730, 1090, 2440],
    [530, 1840, 2480],
    [290, 2240, 2950],
    [570, 860, 2410],
    [320, 890, 2240],
  ] as const;
  const syllables = [0, 3, 1, 2, -1, 4, 0, 1, -1, 2, 3, 0, 4, 1, -1, 0, 2, 1, 3, -1];
  const length = seconds / syllables.length;
  const bands = [0, 1, 2].map(() => ({ y1: 0, y2: 0 }));
  const formant: number[] = [...vowels[0]];
  let phase = 0;
  let noise = 12345;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const index = Math.min(syllables.length - 1, Math.floor(t / length));
    const inside = t / length - index;
    const vowel = syllables[index]!;
    const target = vowels[Math.max(0, vowel)]!;
    const pitch = 118 + 14 * Math.sin(t * 2.1) + (index % 3) * 7 - inside * 9;
    phase = (phase + pitch / rate) % 1;
    noise = (noise * 16807) % 2147483647;
    const hiss = noise / 1073741824 - 1;
    const consonant = vowel >= 0 && inside < 0.2;
    const loud = vowel < 0 ? 0 : Math.sin(Math.PI * Math.min(1, inside)) ** 0.6;
    const throat = consonant ? hiss * 0.5 : (1 - 2 * phase) * 0.9 + hiss * 0.04;
    let sum = 0;
    for (const [k, band] of bands.entries()) {
      formant[k]! += (target[k]! - formant[k]!) * 0.0012;
      const frequency = consonant ? 2_600 + k * 1_300 : formant[k]!;
      const r = Math.exp((-Math.PI * (80 + k * 50)) / rate);
      const y =
        (1 - r) * throat +
        2 * r * Math.cos((2 * Math.PI * frequency) / rate) * band.y1 -
        r * r * band.y2;
      band.y2 = band.y1;
      band.y1 = y;
      sum += y * [1, 0.7, 0.45][k]!;
    }
    out[i] = sum * loud;
  }
  return leveled(buffer);
}

/** Brings a recording to the volume at which voices are sent in the game. */
export function leveled(buffer: AudioBuffer): AudioBuffer {
  const data = buffer.getChannelData(0);
  let sum = 0;
  let peak = 1e-6;
  let n = 0;
  for (const x of data) {
    if (Math.abs(x) > 0.004) {
      sum += x * x;
      n++;
    }
    peak = Math.max(peak, Math.abs(x));
  }
  const gain = Math.min(0.14 / Math.sqrt(sum / Math.max(1, n) || 1), 0.9 / peak);
  for (let i = 0; i < data.length; i++) data[i]! *= gain;
  return buffer;
}
