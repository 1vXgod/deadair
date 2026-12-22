import type { Point3 } from '@deadair/shared';

/**
 * Every sound in the game is synthesised here with Web Audio: no samples, so there is
 * nothing to license or download. One context, four buses (master ← sfx / ambience /
 * music / announcements), looping sources that the scene steers every frame, and
 * one-shot effects placed in 3D.
 */

export type StepSurface = 'concrete' | 'metal' | 'water';

export interface AudioVolumes {
  master: number;
  music: number;
  sfx: number;
}

type LoopName = 'air' | 'hum' | 'generator' | 'pump' | 'water' | 'steam';

interface Loop {
  gain: GainNode;
  panner: PannerNode | null;
  /** Oscillators whose pitch follows the machine's speed. */
  tones: { oscillator: OscillatorNode; base: number }[];
}

const SPEECH_RATE = 0.94;

class AudioEngine {
  private context: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private music!: GainNode;
  private echo!: ConvolverNode;
  private noise!: AudioBuffer;
  private readonly loops = new Map<LoopName, Loop>();
  private volumes: AudioVolumes = { master: 80, music: 60, sfx: 85 };
  private tension: { gain: GainNode; filter: BiquadFilterNode } | null = null;
  private nextAmbientAt = 0;
  private nextAlarmAt = 0;
  private listener: Point3 = { x: 0, y: 0, z: 0 };

  /** Must run inside a click or key handler the first time (browser autoplay rules). */
  unlock() {
    if (typeof AudioContext === 'undefined') return;
    if (!this.context) this.build();
    void this.context?.resume().catch(() => undefined);
  }

  get running(): boolean {
    return this.context?.state === 'running';
  }

  setVolumes(volumes: AudioVolumes) {
    this.volumes = volumes;
    this.applyVolumes();
  }

  /** Fades everything out; the context stays, so coming back is instant. */
  silence() {
    if (!this.context) return;
    for (const name of this.loops.keys()) this.setLoop(name, 0);
    this.setTension(0);
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  }

  private applyVolumes() {
    if (!this.context) return;
    const now = this.context.currentTime;
    this.master.gain.setTargetAtTime(this.volumes.master / 100, now, 0.05);
    this.sfx.gain.setTargetAtTime(this.volumes.sfx / 100, now, 0.05);
    this.music.gain.setTargetAtTime((this.volumes.music / 100) * 0.55, now, 0.05);
  }

  private build() {
    const context = new AudioContext();
    this.context = context;
    this.master = context.createGain();
    const limiter = new DynamicsCompressorNode(context, {
      threshold: -10,
      ratio: 8,
      attack: 0.003,
      release: 0.18,
    });
    this.master.connect(limiter).connect(context.destination);
    this.sfx = context.createGain();
    this.sfx.connect(this.master);
    this.music = context.createGain();
    this.music.connect(this.master);

    // Three seconds of noise, reused by everything that hisses, rushes or clunks.
    this.noise = context.createBuffer(1, context.sampleRate * 3, context.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    // Concrete halls ring: a short synthetic reverb that every effect feeds a little.
    const impulse = context.createBuffer(2, context.sampleRate * 1.7, context.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const samples = impulse.getChannelData(channel);
      for (let i = 0; i < samples.length; i++) {
        samples[i] = (Math.random() * 2 - 1) * (1 - i / samples.length) ** 3.2;
      }
    }
    this.echo = context.createConvolver();
    this.echo.buffer = impulse;
    const wet = context.createGain();
    wet.gain.value = 0.22;
    this.echo.connect(wet).connect(this.sfx);

    this.buildLoops(context);
    this.buildMusic(context);
    this.applyVolumes();
  }

  private noiseSource(context: AudioContext, loop: boolean): AudioBufferSourceNode {
    const source = context.createBufferSource();
    source.buffer = this.noise;
    source.loop = loop;
    return source;
  }

  private panner(context: AudioContext, at: Point3, reach = 26, full = 2): PannerNode {
    return new PannerNode(context, {
      panningModel: 'HRTF',
      distanceModel: 'inverse',
      refDistance: full,
      maxDistance: reach,
      rolloffFactor: 1.35,
      positionX: at.x,
      positionY: at.y,
      positionZ: at.z,
    });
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
      const panner = at ? this.panner(context, at) : null;
      if (panner) gain.connect(panner).connect(this.sfx);
      else gain.connect(this.sfx);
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
      this.loops.set(name, { gain, panner, tones });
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
  }

  private buildMusic(context: AudioContext) {
    // A slow, dissonant bed; the filter opens as time runs out.
    const gain = new GainNode(context, { gain: 0 });
    const filter = new BiquadFilterNode(context, { type: 'lowpass', frequency: 240, Q: 3 });
    filter.connect(gain).connect(this.music);
    gain.connect(this.echo);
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

  setListener(position: Point3, forward: Point3) {
    this.listener = { x: position.x, y: position.y, z: position.z };
    const listener = this.context?.listener;
    if (!listener?.positionX) return;
    listener.positionX.value = position.x;
    listener.positionY.value = position.y;
    listener.positionZ.value = position.z;
    listener.forwardX.value = forward.x;
    listener.forwardY.value = forward.y;
    listener.forwardZ.value = forward.z;
  }

  setLoop(name: LoopName, volume: number, pitch = 1, ease = 0.4) {
    const loop = this.loops.get(name);
    if (!loop || !this.context) return;
    const now = this.context.currentTime;
    loop.gain.gain.setTargetAtTime(volume, now, ease);
    for (const { oscillator, base } of loop.tones) {
      oscillator.frequency.setTargetAtTime(base * pitch, now, ease);
    }
  }

  /** 0 = no music, 1 = the last seconds. */
  setTension(level: number) {
    if (!this.tension || !this.context) return;
    const now = this.context.currentTime;
    this.tension.gain.gain.setTargetAtTime(level > 0 ? 0.35 + level * 0.65 : 0, now, 1.5);
    this.tension.filter.frequency.setTargetAtTime(190 + level * level * 900, now, 1.5);
  }

  /** Distant creaks, drips and knocks, and the alarm while it should sound. */
  ambience(time: number, options: { active: boolean; alarm: 'off' | 'slow' | 'fast' }) {
    if (!this.running) return;
    if (options.active && time > this.nextAmbientAt) {
      this.nextAmbientAt = time + 3.5 + Math.random() * 7;
      const angle = Math.random() * Math.PI * 2;
      const at = {
        x: this.listener.x + Math.cos(angle) * 9,
        y: this.listener.y + 2,
        z: this.listener.z + Math.sin(angle) * 9,
      };
      const pick = Math.random();
      if (pick < 0.5) this.tone(at, 900 + Math.random() * 700, 0.09, 0.09, 'sine', 0.55);
      else if (pick < 0.8) this.creak(at);
      else this.thud(at, 60, 0.35);
    }
    if (options.alarm !== 'off' && time > this.nextAlarmAt) {
      this.nextAlarmAt = time + (options.alarm === 'fast' ? 1.25 : 2.6);
      this.klaxon({ x: 0, y: 5.5, z: -8 }, options.alarm === 'fast' ? 0.34 : 0.22);
    }
  }

  // -------------------------------------------------------------------------
  // One-shots
  // -------------------------------------------------------------------------

  private output(at: Point3 | null, wet = 1): AudioNode | null {
    const context = this.context;
    if (!context || context.state !== 'running') return null;
    const node = context.createGain();
    if (at) node.connect(this.panner(context, at)).connect(this.sfx);
    else node.connect(this.sfx);
    if (wet > 0) {
      const send = new GainNode(context, {
        gain: at
          ? wet / Math.max(1, Math.hypot(at.x - this.listener.x, at.z - this.listener.z) / 4)
          : wet * 0.5,
      });
      node.connect(send).connect(this.echo);
    }
    return node;
  }

  /** `slide` is the factor the pitch reaches at the end. */
  private tone(
    at: Point3 | null,
    frequency: number,
    seconds: number,
    volume: number,
    type: OscillatorType = 'sine',
    slide = 1,
    delay = 0,
  ) {
    const out = this.output(at);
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
    at: Point3 | null,
    type: BiquadFilterType,
    frequency: number,
    seconds: number,
    volume: number,
    options: { q?: number; slide?: number; delay?: number; attack?: number } = {},
  ) {
    const out = this.output(at);
    if (!out || !this.context) return;
    const { q = 0.8, slide = 1, delay = 0, attack = 0.004 } = options;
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

  private thud(at: Point3 | null, frequency = 70, volume = 0.6, delay = 0) {
    this.tone(at, frequency, 0.28, volume, 'sine', 0.45, delay);
    this.burst(at, 'lowpass', 420, 0.16, volume * 0.6, { delay });
  }

  private creak(at: Point3) {
    const base = 150 + Math.random() * 160;
    this.tone(at, base, 1.1, 0.05, 'sawtooth', 0.72);
    this.tone(at, base * 2.76, 0.8, 0.03, 'triangle', 0.8, 0.1);
  }

  private klaxon(at: Point3, volume: number) {
    this.tone(at, 415, 0.62, volume, 'sawtooth', 0.86);
    this.tone(at, 623, 0.62, volume * 0.45, 'square', 0.86);
  }

  footstep(at: Point3, surface: StepSurface, volume: number) {
    // Feet are below the ears: played slightly ahead of nothing, just under the listener.
    const p = { x: at.x, y: at.y - 0.8, z: at.z };
    const v = volume * (0.8 + Math.random() * 0.4);
    if (surface === 'water') {
      this.burst(p, 'bandpass', 700 + Math.random() * 500, 0.26, v * 0.5, { slide: 0.5 });
      this.burst(p, 'highpass', 2400, 0.18, v * 0.12, { delay: 0.03 });
    } else if (surface === 'metal') {
      this.burst(p, 'bandpass', 900 + Math.random() * 300, 0.09, v * 0.4, { q: 3 });
      this.tone(p, 210 + Math.random() * 40, 0.14, v * 0.1, 'triangle', 0.9);
    } else {
      this.burst(p, 'lowpass', 520 + Math.random() * 240, 0.085, v * 0.55);
      this.burst(p, 'bandpass', 1900, 0.035, v * 0.09, { q: 1.5 });
    }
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

  fuseDrop(at: Point3) {
    this.tone(at, 760, 0.12, 0.2, 'triangle', 0.7);
    this.thud(at, 150, 0.3);
    this.tone(at, 690, 0.08, 0.1, 'triangle', 0.7, 0.13);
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

  blastDoor(at: Point3) {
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
    line.volume = Math.min(1, (this.volumes.master / 100) * (this.volumes.sfx / 100));
    setTimeout(() => this.running && speechSynthesis.speak(line), 750);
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
