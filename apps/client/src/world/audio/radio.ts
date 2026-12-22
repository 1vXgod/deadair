import { glide, type AudioGraph } from './graph';

/** Low-pass of a clear and of a dying transmission. */
const CLEAR_HZ = 2_900;
const POOR_HZ = 1_700;
/** Seconds until the next look at how badly it breaks up. */
const STEP = 0.1;

/**
 * The loudspeaker of the player's walkie-talkie. Voices sent to `input` come out thin,
 * squashed and crackling, without direction, and break up when the speaker's battery dies:
 *
 *   voice → high-pass → low-pass → overdrive → squash → drop-outs ┐
 *   hiss and crackle ─────────────────────────────────────────────┴→ gate → voice volume
 */
export class RadioReceiver {
  readonly input: GainNode;
  private readonly context: AudioContext;
  private readonly tone: BiquadFilterNode;
  private readonly chop: GainNode;
  private readonly hiss: GainNode;
  private readonly crackle: GainNode;
  private readonly gate: GainNode;
  private readonly click: GainNode;
  private readonly sources: AudioBufferSourceNode[] = [];
  private open = false;
  private droppedUntil = 0;

  constructor(private readonly graph: AudioGraph) {
    const context = graph.context!;
    this.context = context;
    const out = graph.voice;
    this.input = context.createGain();
    const thin = new BiquadFilterNode(context, { type: 'highpass', frequency: 520, Q: 1 });
    const thinner = new BiquadFilterNode(context, { type: 'highpass', frequency: 380, Q: 0 });
    this.tone = new BiquadFilterNode(context, { type: 'lowpass', frequency: CLEAR_HZ, Q: 3 });
    const squash = new DynamicsCompressorNode(context, {
      threshold: -28,
      knee: 8,
      ratio: 9,
      attack: 0.004,
      release: 0.09,
    });
    const drive = new WaveShaperNode(context, { curve: driveCurve(), oversample: '2x' });
    this.chop = context.createGain();
    this.gate = new GainNode(context, { gain: 0 });
    this.input
      .connect(thin)
      .connect(thinner)
      .connect(squash)
      .connect(drive)
      .connect(this.tone)
      .connect(new GainNode(context, { gain: 0.5 }))
      .connect(this.chop)
      .connect(this.gate)
      .connect(out);

    const band = new BiquadFilterNode(context, { type: 'bandpass', frequency: 1_900, Q: 0.6 });
    this.hiss = new GainNode(context, { gain: 0 });
    this.play(graph.noise, band);
    band.connect(this.hiss).connect(this.gate);
    this.crackle = new GainNode(context, { gain: 0 });
    const snap = new BiquadFilterNode(context, { type: 'bandpass', frequency: 2_200, Q: 0.9 });
    this.play(crackles(context), snap);
    snap.connect(this.crackle).connect(this.gate);

    // The burst of noise when a transmission ends has its own way out: the gate is shut by then.
    this.click = new GainNode(context, { gain: 0 });
    band.connect(this.click).connect(out);
  }

  private play(buffer: AudioBuffer, to: AudioNode) {
    const source = new AudioBufferSourceNode(this.context, { buffer, loop: true });
    source.connect(to);
    source.start(0, Math.random() * buffer.duration);
    this.sources.push(source);
  }

  /** About 10× a second: is someone transmitting, and how well do we get them (0…1)? */
  update(open: boolean, quality: number) {
    const { context } = this;
    const now = context.currentTime;
    if (open !== this.open) {
      this.open = open;
      this.graph.radioOpen = open;
      this.squelch(open ? 0.05 : 0.11, open ? 0.12 : 0.2);
    }
    glide(this.gate.gain, open ? 1 : 0, context, 0.012);
    if (!open) return;
    const bad = 1 - quality;
    glide(this.tone.frequency, POOR_HZ + (CLEAR_HZ - POOR_HZ) * quality, context, 0.1);
    glide(this.hiss.gain, 0.016 + 0.2 * bad ** 1.5, context, 0.08);
    glide(this.crackle.gain, 0.12 + 0.75 * bad, context, 0.08);
    // Drop-outs: none with a good battery, constant stutter with the last of it.
    if (now < this.droppedUntil || Math.random() > bad ** 1.6 * 0.85) return;
    const from = now + Math.random() * STEP * 0.6;
    const length = 0.04 + Math.random() * (0.08 + 0.22 * bad);
    this.droppedUntil = from + length + 0.03;
    this.chop.gain.setTargetAtTime(0.04, from, 0.006);
    this.chop.gain.setTargetAtTime(1, from + length, 0.008);
  }

  private squelch(seconds: number, volume: number) {
    const now = this.context.currentTime;
    this.click.gain.cancelScheduledValues(now);
    this.click.gain.setTargetAtTime(volume, now, 0.004);
    this.click.gain.setTargetAtTime(0, now + seconds, 0.012);
  }

  dispose() {
    this.graph.radioOpen = false;
    for (const source of this.sources) source.stop();
    for (const node of [this.input, this.gate, this.click]) node.disconnect();
  }
}

/** Soft clipping: the small loudspeaker is always a little too loud for itself. */
function driveCurve(): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(1025);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * 3.2) / Math.tanh(3.2);
  }
  return curve;
}

/** Four seconds of irregular tiny snaps. */
function crackles(context: BaseAudioContext): AudioBuffer {
  const rate = context.sampleRate;
  const buffer = context.createBuffer(1, rate * 4, rate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < 46; i++) {
    const at = Math.floor(Math.random() * (data.length - 400));
    const strength = 0.25 + 0.75 * Math.random() ** 2;
    const length = 30 + Math.random() * 260;
    for (let k = 0; k < length; k++) {
      data[at + k]! += (Math.random() * 2 - 1) * strength * Math.exp((-5 * k) / length);
    }
  }
  return buffer;
}
