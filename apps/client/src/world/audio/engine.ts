import { roomAt, ROOMS, SOUND, type Point3, type Reach } from '@deadair/shared';
import { BOUNCES } from '../falling';
import { glide, graph, SpatialEmitter } from './graph';
import { anyRecording, loadRecordings, recording } from './recordings';

/**
 * Every sound effect of the game except breathing (breath.ts) and steps (steps.ts): looping machines that the scene
 * steers every frame, and one-shot effects. They are synthesised here with Web Audio, apart from
 * the few recordings. Everything with a place plays through a SpatialEmitter, so walls, doors and
 * rooms treat a footstep the same way as a generator.
 */

type MachineName = 'air' | 'hum' | 'generator' | 'pump' | 'water' | 'steam';
/** One for every charging station a level can have. */
export const CHARGERS = ['charger0', 'charger1', 'charger2'] as const;
type LoopName = MachineName | (typeof CHARGERS)[number];

interface Loop {
  gain: GainNode;
  /** Missing for sounds that are everywhere. */
  emitter: SpatialEmitter | null;
  /** Oscillators whose pitch follows the machine's speed. */
  tones: { oscillator: OscillatorNode; base: number }[];
}

/** Where a sound comes from, and how far it carries if not the usual way. */
type Spot = Point3 & { reach?: Reach };

const SPEECH_RATE = 0.94;

class AudioEngine {
  private context: AudioContext | null = null;
  /** Sounds without a place: right in front of the player. */
  private plain!: GainNode;
  private readonly loops = new Map<LoopName, Loop>();
  private readonly shots = new Map<string, { emitter: SpatialEmitter; until: number }>();
  private tension: { gain: GainNode; filter: BiquadFilterNode } | null = null;
  private nextAmbientAt = 0;
  private nextAlarmAt = 0;
  /** For the announcements: the browser's speech does not go through the graph. */
  private speechVolume = 1;

  /** Must run inside a click or key handler the first time (browser autoplay rules). */
  unlock() {
    const context = graph.unlock();
    if (!context || this.context) return;
    this.context = context;
    const { dry, wet } = graph.sfx;
    this.plain = context.createGain();
    this.plain.connect(dry);
    this.plain.connect(new GainNode(context, { gain: 0.5 })).connect(wet);
    this.buildLoops(context);
    this.buildMusic(context);
    void loadRecordings(context);
  }

  get running(): boolean {
    return this.context !== null && graph.running;
  }

  /** Master × effects volume, 0…1. */
  setSpeechVolume(volume: number) {
    this.speechVolume = volume;
  }

  /** Fades everything out; the context stays, so coming back is instant. */
  silence() {
    if (!this.context) return;
    for (const name of this.loops.keys()) this.setLoop(name, 0);
    this.setTension(0);
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  }

  private noiseSource(context: AudioContext, loop: boolean): AudioBufferSourceNode {
    const source = context.createBufferSource();
    source.buffer = graph.noise;
    source.loop = loop;
    return source;
  }

  private buildLoops(context: AudioContext) {
    const loop = (
      name: LoopName,
      at: Point3 | null,
      layers: {
        noise?: { type: BiquadFilterType; frequency: number; q?: number; gain: number }[];
        tones?: { type: OscillatorType; frequency: number; gain: number }[];
      },
      tremolo?: { rate: number; depth: number },
      reach: Reach = SOUND.machines,
    ) => {
      const gain = context.createGain();
      gain.gain.value = 0;
      const body = context.createGain();
      if (tremolo) {
        const lfo = new OscillatorNode(context, { frequency: tremolo.rate });
        const depth = new GainNode(context, { gain: tremolo.depth });
        lfo.connect(depth).connect(body.gain);
        lfo.start();
      }
      body.connect(gain);
      const emitter = at && new SpatialEmitter(graph, { at, reach, wet: 0.6 });
      gain.connect(emitter ? emitter.input : graph.sfx.dry);
      for (const layer of layers.noise ?? []) {
        const source = this.noiseSource(context, true);
        const filter = new BiquadFilterNode(context, {
          type: layer.type,
          frequency: layer.frequency,
          Q: layer.q ?? 0.7,
        });
        source
          .connect(filter)
          .connect(new GainNode(context, { gain: layer.gain }))
          .connect(body);
        source.start(0, Math.random() * 2);
      }
      const tones = (layers.tones ?? []).map((tone) => {
        const oscillator = new OscillatorNode(context, {
          type: tone.type,
          frequency: tone.frequency,
        });
        oscillator.connect(new GainNode(context, { gain: tone.gain })).connect(body);
        oscillator.start();
        return { oscillator, base: tone.frequency };
      });
      this.loops.set(name, { gain, emitter, tones });
    };

    loop('air', null, {
      noise: [
        { type: 'lowpass', frequency: 170, gain: 0.8 },
        { type: 'bandpass', frequency: 620, q: 1.2, gain: 0.05 },
      ],
      tones: [{ type: 'sine', frequency: 47, gain: 0.12 }],
    });
    loop(
      'hum',
      { x: 0, y: 2.5, z: 0 },
      {
        tones: [
          { type: 'sawtooth', frequency: 50, gain: 0.05 },
          { type: 'sine', frequency: 100, gain: 0.16 },
          { type: 'sine', frequency: 150.6, gain: 0.05 },
        ],
      },
      { rate: 0.7, depth: 0.25 },
    );
    loop(
      'generator',
      { x: 26, y: 1.6, z: -4 },
      {
        noise: [
          { type: 'lowpass', frequency: 260, gain: 0.8 },
          { type: 'bandpass', frequency: 1500, q: 0.9, gain: 0.06 },
        ],
        tones: [
          { type: 'sawtooth', frequency: 37, gain: 0.3 },
          { type: 'square', frequency: 74.4, gain: 0.09 },
          { type: 'sine', frequency: 148, gain: 0.12 },
        ],
      },
      { rate: 12.5, depth: 0.3 },
    );
    loop(
      'pump',
      { x: 0, y: -0.6, z: 33.4 },
      {
        noise: [{ type: 'bandpass', frequency: 420, q: 0.8, gain: 0.5 }],
        tones: [
          { type: 'triangle', frequency: 58, gain: 0.4 },
          { type: 'sine', frequency: 233, gain: 0.05 },
        ],
      },
      { rate: 5.2, depth: 0.45 },
    );
    loop(
      'water',
      { x: 0, y: -1.2, z: 29 },
      {
        noise: [
          { type: 'bandpass', frequency: 480, q: 0.6, gain: 0.5 },
          { type: 'highpass', frequency: 2600, gain: 0.07 },
        ],
      },
      { rate: 0.31, depth: 0.35 },
    );
    loop(
      'steam',
      { x: 9, y: 4, z: -2 },
      {
        noise: [{ type: 'highpass', frequency: 3200, gain: 0.5 }],
      },
    );
    // A transformer hum with a whine on top that climbs while a battery fills up.
    for (const name of CHARGERS) {
      loop(
        name,
        { x: 0, y: 0, z: 0 },
        {
          noise: [{ type: 'bandpass', frequency: 3_100, q: 1.4, gain: 0.05 }],
          tones: [
            { type: 'sawtooth', frequency: 100, gain: 0.16 },
            { type: 'square', frequency: 203, gain: 0.05 },
            { type: 'triangle', frequency: 610, gain: 0.11 },
          ],
        },
        { rate: 8.5, depth: 0.35 },
        SOUND.charger,
      );
    }
  }

  private buildMusic(context: AudioContext) {
    // A slow, dissonant bed; the filter opens as time runs out.
    const gain = new GainNode(context, { gain: 0 });
    const filter = new BiquadFilterNode(context, { type: 'lowpass', frequency: 240, Q: 3 });
    filter.connect(gain).connect(graph.music);
    for (const [i, frequency] of [41.2, 41.5, 61.9, 82.1, 87.3].entries()) {
      const oscillator = new OscillatorNode(context, {
        type: i < 3 ? 'sawtooth' : 'triangle',
        frequency,
      });
      const level = new GainNode(context, { gain: 0.16 });
      const lfo = new OscillatorNode(context, { frequency: 0.043 + i * 0.031 });
      lfo.connect(new GainNode(context, { gain: 0.12 })).connect(level.gain);
      oscillator.connect(level).connect(filter);
      oscillator.start();
      lfo.start();
    }
    this.tension = { gain, filter };
  }

  // -------------------------------------------------------------------------
  // Steered every frame by the scene
  // -------------------------------------------------------------------------

  setLoop(name: LoopName, volume: number, pitch = 1, ease = 0.4) {
    const loop = this.loops.get(name);
    if (!loop || !this.context) return;
    glide(loop.gain.gain, volume, this.context, ease);
    for (const { oscillator, base } of loop.tones) {
      glide(oscillator.frequency, base * pitch, this.context, ease);
    }
  }

  /** Moves a machine that is not where it was last round. */
  placeLoop(name: LoopName, at: Point3) {
    this.loops.get(name)?.emitter?.moveTo(at);
  }

  /** How this machine reaches the listener right now (shown by the sound test page). */
  heard(name: LoopName) {
    return this.loops.get(name)?.emitter?.heard ?? null;
  }

  /** 0 = no music, 1 = the last seconds. */
  setTension(level: number) {
    if (!this.tension || !this.context) return;
    glide(this.tension.gain.gain, level > 0 ? 0.35 + level * 0.65 : 0, this.context, 1.5);
    glide(this.tension.filter.frequency, 190 + level * level * 900, this.context, 1.5);
  }

  /** Distant creaks, drips and knocks, and the alarm while it should sound. */
  ambience(time: number, options: { active: boolean; alarm: 'off' | 'slow' | 'fast' }) {
    if (!this.running) return;
    this.tidy();
    const { ear } = graph;
    if (options.active && time > this.nextAmbientAt) {
      this.nextAmbientAt = time + 3.5 + Math.random() * 7;
      const angle = Math.random() * Math.PI * 2;
      const at = {
        x: ear.x + Math.cos(angle) * 9,
        y: ear.y + 2,
        z: ear.z + Math.sin(angle) * 9,
      };
      const pick = Math.random();
      if (pick < 0.5) this.tone(at, 900 + Math.random() * 700, 0.09, 0.09, 'sine', 0.55);
      else if (pick < 0.8) this.creak(at);
      else this.thud(at, 60, 0.35);
    }
    if (options.alarm !== 'off' && time > this.nextAlarmAt) {
      this.nextAlarmAt = time + (options.alarm === 'fast' ? 1.25 : 2.6);
      // Every room has its own siren under the ceiling.
      const id = roomAt(ear, 0.3) ?? 'hall';
      const r = ROOMS[id];
      this.klaxon(
        { x: (r.minX + r.maxX) / 2, y: r.ceiling - 0.4, z: r.minZ + 1.5, reach: SOUND.loud },
        options.alarm === 'fast' ? 0.34 : 0.22,
      );
    }
  }

  // -------------------------------------------------------------------------
  // One-shots
  // -------------------------------------------------------------------------

  /** Where to send a sound that lasts `seconds`. Sounds at one spot share an emitter. */
  private output(at: Spot | null, seconds: number): AudioNode | null {
    if (!this.context || !this.running) return null;
    if (!at) return this.plain;
    const reach = at.reach ?? SOUND.effects;
    const key = `${at.x.toFixed(2)} ${at.y.toFixed(2)} ${at.z.toFixed(2)} ${reach.silent}`;
    let shot = this.shots.get(key);
    if (!shot) {
      const emitter = new SpatialEmitter(graph, { at, reach });
      shot = { emitter, until: 0 };
      this.shots.set(key, shot);
    }
    shot.until = Math.max(shot.until, this.context.currentTime + seconds + 0.2);
    return shot.emitter.input;
  }

  /** Removes the emitters of sounds that have ended. */
  private tidy() {
    const now = this.context!.currentTime;
    for (const [key, { emitter, until }] of this.shots) {
      if (until > now) continue;
      emitter.dispose();
      this.shots.delete(key);
    }
  }

  /** `slide` is the factor the pitch reaches at the end. */
  private tone(
    at: Spot | null,
    frequency: number,
    seconds: number,
    volume: number,
    type: OscillatorType = 'sine',
    slide = 1,
    delay = 0,
  ) {
    const out = this.output(at, delay + seconds);
    if (!out || !this.context) return;
    const start = this.context.currentTime + delay;
    const oscillator = new OscillatorNode(this.context, { type, frequency });
    oscillator.frequency.setValueAtTime(frequency, start);
    oscillator.frequency.exponentialRampToValueAtTime(
      Math.max(20, frequency * slide),
      start + seconds,
    );
    const envelope = new GainNode(this.context, { gain: 0 });
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(volume, start + Math.min(0.012, seconds / 4));
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    oscillator.connect(envelope).connect(out);
    oscillator.start(start);
    oscillator.stop(start + seconds + 0.02);
  }

  private burst(
    at: Spot | null,
    type: BiquadFilterType,
    frequency: number,
    seconds: number,
    volume: number,
    options: { q?: number; slide?: number; delay?: number; attack?: number } = {},
  ) {
    const { q = 0.8, slide = 1, delay = 0, attack = 0.004 } = options;
    const out = this.output(at, delay + seconds);
    if (!out || !this.context) return;
    const start = this.context.currentTime + delay;
    const source = this.noiseSource(this.context, true);
    const filter = new BiquadFilterNode(this.context, { type, frequency, Q: q });
    filter.frequency.setValueAtTime(frequency, start);
    filter.frequency.exponentialRampToValueAtTime(frequency * slide, start + seconds);
    const envelope = new GainNode(this.context, { gain: 0 });
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(volume, start + attack);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    source.connect(filter).connect(envelope).connect(out);
    source.start(start, Math.random() * 2);
    source.stop(start + seconds + 0.02);
  }

  /** One of the recordings with this name, every time a little higher or lower. */
  private sample(at: Spot | null, name: string, volume: number) {
    const buffer = anyRecording(name);
    const out = buffer && this.output(at, buffer.duration);
    if (!out || !this.context) return;
    const source = new AudioBufferSourceNode(this.context, {
      buffer,
      playbackRate: 0.96 + Math.random() * 0.08,
    });
    source.connect(new GainNode(this.context, { gain: volume })).connect(out);
    source.start();
  }

  private thud(at: Spot | null, frequency = 70, volume = 0.6, delay = 0) {
    this.tone(at, frequency, 0.28, volume, 'sine', 0.45, delay);
    this.burst(at, 'lowpass', 420, 0.16, volume * 0.6, { delay });
  }

  private creak(at: Spot) {
    const base = 150 + Math.random() * 160;
    this.tone(at, base, 1.1, 0.05, 'sawtooth', 0.72);
    this.tone(at, base * 2.76, 0.8, 0.03, 'triangle', 0.8, 0.1);
  }

  private klaxon(at: Spot, volume: number) {
    this.tone(at, 415, 0.62, volume, 'sawtooth', 0.86);
    this.tone(at, 623, 0.62, volume * 0.45, 'square', 0.86);
  }

  /** Struck metal: overtones that don't fit together, the high ones gone first. */
  private clang(at: Spot | null, frequency: number, volume: number, seconds = 0.3) {
    for (const [ratio, level, length] of [
      [1, 1, 1],
      [2.76, 0.55, 0.8],
      [5.4, 0.3, 0.45],
      [8.93, 0.16, 0.25],
    ] as const) {
      this.tone(at, frequency * ratio, seconds * length, volume * level, 'sine', 0.985);
    }
  }

  /** One certain recording, at a place or right in front of the player. */
  recorded(at: Spot | null, sound: { id: string; rate: number; volume: number; cutoff: number }) {
    const buffer = recording(sound.id);
    const out = buffer && this.output(at, buffer.duration / sound.rate);
    if (!out || !this.context) return;
    const source = new AudioBufferSourceNode(this.context, { buffer, playbackRate: sound.rate });
    source
      .connect(
        new BiquadFilterNode(this.context, { type: 'lowpass', frequency: sound.cutoff, Q: 0 }),
      )
      .connect(new GainNode(this.context, { gain: sound.volume }))
      .connect(out);
    source.start();
  }

  /** The button of a flashlight: ours, or the one of a team mate standing at `at`. */
  torchClick(at: Point3 | null = null) {
    if (at) this.sample({ x: at.x, y: at.y, z: at.z, reach: SOUND.click }, 'torch-click', 0.5);
    else this.sample(null, 'torch-click', 0.22);
  }

  switchClunk(at: Point3) {
    this.burst(at, 'bandpass', 1500, 0.05, 0.6, { q: 2 });
    this.thud(at, 120, 0.4, 0.05);
    this.tone(at, 780, 0.1, 0.05, 'square', 1, 0.07);
  }

  fusePickup(at: Point3) {
    this.tone(at, 1240, 0.09, 0.14, 'triangle', 0.8);
    this.burst(at, 'bandpass', 2600, 0.06, 0.3, { q: 3 });
  }

  /** `metres`: how far it fell. From one floor to the next everyone around hears it. */
  fuseDrop(where: Point3, metres = 0) {
    if (metres < 1) {
      this.tone(where, 760, 0.12, 0.2, 'triangle', 0.7);
      this.thud(where, 150, 0.3);
      this.tone(where, 690, 0.08, 0.1, 'triangle', 0.7, 0.13);
      return;
    }
    const at = { ...where, reach: SOUND.crash };
    this.thud(at, 105, 0.9);
    this.burst(at, 'bandpass', 2_100, 0.12, 0.7, { q: 1.2 });
    this.clang(at, 415, 0.24, 0.6);
    let delay = 0;
    let level = 0.85;
    for (const seconds of BOUNCES) {
      delay += seconds;
      level *= 0.45;
      this.thud(at, 130, 0.5 * level, delay);
      this.tone(at, 700, 0.14, 0.4 * level, 'triangle', 0.8, delay);
      this.tone(at, 1_930, 0.1, 0.2 * level, 'sine', 0.95, delay);
    }
  }

  fuseInstall(at: Point3) {
    this.thud(at, 110, 0.55);
    this.burst(at, 'highpass', 3000, 0.22, 0.25, { delay: 0.09 });
    this.tone(at, 100, 0.8, 0.18, 'sawtooth', 1, 0.12);
  }

  valve(at: Point3) {
    this.tone(at, 330, 0.7, 0.08, 'sawtooth', 1.35);
    this.burst(at, 'bandpass', 900, 0.8, 0.22, { slide: 1.8, attack: 0.15 });
  }

  panel(at: Point3) {
    this.burst(at, 'bandpass', 1900, 0.03, 0.4, { q: 2 });
    this.tone(at, 660, 0.14, 0.12, 'square');
    this.tone(at, 880, 0.2, 0.12, 'square', 1, 0.14);
  }

  // Knobs, buttons and keys: only heard close by.

  press(where: Point3) {
    const at = { ...where, reach: SOUND.controls };
    this.burst(at, 'bandpass', 1_900, 0.03, 0.5, { q: 2 });
    this.thud(at, 190, 0.18, 0.012);
  }

  /** The fuel valve moves on by one. */
  ratchet(where: Point3) {
    const at = { ...where, reach: SOUND.controls };
    for (const delay of [0, 0.05, 0.11]) {
      this.burst(at, 'bandpass', 2_600, 0.02, 0.45, { q: 3, delay });
    }
    this.thud(at, 140, 0.25, 0.11);
  }

  /** The lever locks the valve wheel. */
  wheelLock(at: Point3) {
    this.burst(at, 'bandpass', 850, 0.12, 0.4, { q: 1.5 });
    this.thud(at, 88, 0.6, 0.09);
    this.clang(at, 520, 0.09, 0.35);
  }

  /** The clasps of the medkit. */
  medkitCase(where: Point3) {
    const at = { ...where, reach: SOUND.controls };
    for (const delay of [0, 0.09]) this.burst(at, 'bandpass', 3_100, 0.025, 0.5, { q: 3, delay });
    this.thud(at, 210, 0.2, 0.05);
  }

  /** The code lock: right, and the bolt moves; or wrong. */
  codeLock(where: Point3, ok: boolean) {
    const at = { ...where, reach: SOUND.controls };
    if (ok) {
      this.tone(at, 880, 0.09, 0.12, 'square');
      this.tone(at, 1_320, 0.16, 0.12, 'square', 1, 0.1);
      this.thud(at, 95, 0.6, 0.3);
      return;
    }
    for (const delay of [0, 0.17]) this.tone(at, 230, 0.13, 0.14, 'square', 1, delay);
  }

  computer(where: Point3, what: 'key' | 'wrong' | 'open') {
    const at = { ...where, reach: SOUND.controls };
    if (what === 'key') {
      this.burst(at, 'bandpass', 2_300 + Math.random() * 700, 0.022, 0.4, { q: 1.6 });
    } else if (what === 'wrong') {
      for (const delay of [0, 0.15]) this.tone(at, 310, 0.11, 0.11, 'square', 1, delay);
    } else {
      for (const [i, note] of [523, 659, 784].entries()) {
        this.tone(at, note, 0.16, 0.09, 'triangle', 1, i * 0.09);
      }
    }
  }

  // Failures: heard far away.

  /** A short circuit in the switchboard. */
  bang(where: Point3) {
    const at = { ...where, reach: SOUND.loud };
    this.thud(at, 52, 1);
    this.burst(at, 'highpass', 1_600, 0.16, 0.9);
    this.burst(at, 'bandpass', 700, 0.5, 0.6, { slide: 0.4 });
    for (let i = 0; i < 6; i++) {
      this.burst(at, 'highpass', 4_000, 0.04, 0.35, { delay: 0.2 + Math.random() * 0.7 });
    }
  }

  /** The breaker behind the relays: it takes the power of the sector with it. */
  breaker(where: Point3) {
    const at = { ...where, reach: SOUND.loud };
    this.thud(at, 64, 1);
    this.clang(at, 240, 0.3, 0.7);
    this.burst(at, 'highpass', 2_400, 0.12, 0.6);
    this.tone(at, 170, 1.5, 0.3, 'sawtooth', 0.18, 0.08);
  }

  /** ...and gives it back. */
  breakerOn(where: Point3) {
    const at = { ...where, reach: SOUND.loud };
    this.thud(at, 78, 0.8);
    this.clang(at, 300, 0.16, 0.4);
    this.tone(at, 60, 0.9, 0.2, 'sawtooth', 2.4, 0.06);
  }

  /** Water shoots out of a pipe. */
  pipeBurst(where: Point3) {
    const at = { ...where, reach: SOUND.loud };
    this.thud(at, 58, 1);
    this.clang(at, 330, 0.3, 0.5);
    this.burst(at, 'bandpass', 1_500, 5.5, 0.55, { q: 0.5, slide: 0.5, attack: 0.03 });
    this.burst(at, 'highpass', 3_400, 3.8, 0.3, { slide: 0.6, attack: 0.03 });
  }

  /** The injured worker: a call that carries, or a groan. */
  worker(where: Point3, what: 'call' | 'groan') {
    const at = { ...where, reach: SOUND.calls };
    if (what === 'call') this.sample(at, 'help', 1);
    else this.sample(at, 'groan', 0.7);
  }

  /** The clock was moved forwards or back. */
  clockMoved(better: boolean) {
    const [first, second] = better ? [660, 990] : [440, 294];
    this.tone(null, first, 0.13, 0.08, 'triangle');
    this.tone(null, second, 0.3, 0.08, 'triangle', 1, 0.14);
  }

  denied() {
    this.tone(null, 190, 0.13, 0.1, 'square');
    this.tone(null, 160, 0.2, 0.1, 'square', 1, 0.15);
  }

  tripped(at: Point3) {
    this.burst(at, 'highpass', 1800, 0.35, 0.7);
    for (let i = 0; i < 3; i++) this.tone(at, 240, 0.24, 0.3, 'sawtooth', 0.92, i * 0.34);
    this.thud(at, 46, 0.8, 0.05);
  }

  doorSlide(at: Point3, opening: boolean) {
    this.burst(at, 'bandpass', 480, 0.45, 0.45, { slide: opening ? 1.8 : 0.6, attack: 0.06 });
    this.tone(at, 92, 0.4, 0.14, 'sawtooth', opening ? 1.3 : 0.8);
    this.thud(at, 62, 0.7, 0.4);
  }

  blastDoor(where: Point3) {
    const at = { ...where, reach: SOUND.loud };
    this.thud(at, 44, 1);
    this.burst(at, 'lowpass', 380, 2.2, 0.7, { attack: 0.3, slide: 0.6 });
    this.tone(at, 58, 2, 0.3, 'sawtooth', 1.25, 0.1);
    this.thud(at, 40, 1, 2.05);
  }

  tremor() {
    this.burst(null, 'lowpass', 110, 3.4, 1, { attack: 0.5, slide: 0.6 });
    this.tone(null, 34, 3, 0.5, 'sine', 0.8);
  }

  powerDown() {
    this.tone(null, 180, 1.4, 0.22, 'sawtooth', 0.18);
    this.thud(null, 50, 0.7);
  }

  powerUp() {
    this.tone(null, 46, 2.4, 0.24, 'sawtooth', 4);
    this.thud(null, 60, 0.7, 2.1);
    this.burst(null, 'highpass', 2600, 0.3, 0.16, { delay: 2.1 });
  }

  /** Two-note public-address chime, then the line spoken if the browser has a voice. */
  announce(text: string, language: string, urgent: boolean) {
    if (!this.running) return;
    this.tone(null, urgent ? 740 : 587, 0.42, 0.16, 'triangle');
    this.tone(null, urgent ? 740 : 440, 0.6, 0.16, 'triangle', 1, 0.24);
    if (typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined')
      return;
    const voice = speechSynthesis
      .getVoices()
      .find((v) => v.lang.toLowerCase().startsWith(language));
    if (!voice) return; // captions are always on screen
    speechSynthesis.cancel();
    const line = new SpeechSynthesisUtterance(text);
    line.voice = voice;
    line.lang = voice.lang;
    line.rate = SPEECH_RATE;
    line.pitch = 0.75;
    line.volume = this.speechVolume;
    setTimeout(() => this.running && speechSynthesis.speak(line), 750);
  }

  // The player's own walkie-talkie: at the ear, so without a place.

  /** Talk key accepted (`on`) or let go. */
  radioKey(on: boolean) {
    this.burst(null, 'bandpass', on ? 2300 : 1700, 0.035, 0.3, { q: 1.6 });
    if (on) this.tone(null, 1320, 0.05, 0.05, 'square', 1, 0.03);
  }

  /** Channel busy or battery empty. */
  radioRefused() {
    for (const delay of [0, 0.13]) this.tone(null, 420, 0.09, 0.09, 'square', 1, delay);
  }

  radioLow() {
    for (const delay of [0, 0.16]) this.tone(null, 1870, 0.07, 0.06, 'square', 1, delay);
  }

  /** The battery ran out: the little speaker dies with a falling note. */
  radioOff() {
    this.tone(null, 880, 0.5, 0.09, 'square', 0.3);
    this.burst(null, 'bandpass', 1500, 0.3, 0.2, { slide: 0.4 });
  }

  /** Enough charge to work again. */
  radioBack() {
    this.burst(null, 'bandpass', 1900, 0.12, 0.18);
    this.tone(null, 660, 0.09, 0.07, 'square', 1, 0.1);
    this.tone(null, 990, 0.12, 0.07, 'square', 1, 0.2);
  }

  radioCharged() {
    this.tone(null, 990, 0.08, 0.07, 'square');
    this.tone(null, 1480, 0.12, 0.07, 'square', 1, 0.09);
  }

  success() {
    for (const [i, f] of [392, 494, 587, 784].entries())
      this.tone(null, f, 1.6 - i * 0.2, 0.12, 'triangle', 1, i * 0.16);
  }

  failure() {
    for (const [i, f] of [220, 207, 155].entries())
      this.tone(null, f, 1.8, 0.14, 'sawtooth', 0.7, i * 0.32);
    this.burst(null, 'lowpass', 300, 3, 0.8, { attack: 0.4 });
  }

  click() {
    this.tone(null, 1150, 0.04, 0.05, 'square');
  }
}

export const audio = new AudioEngine();
