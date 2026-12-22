import { useVoicePrefs, voicePrefs } from '../../stores/voice-prefs';
import { glide, graph } from './graph';
import { LoudnessMeter } from './loudness';

const TICK_MS = 50;
const DEFAULT_DEVICE = 'default';

/**
 * The player's microphone, shared by the voice chat and the test in the settings:
 *
 *   microphone → own volume (calibrated) → limiter → track that is sent
 *            └→ loudness meter
 *
 * The browser's automatic gain is off because it makes whispers and shouts equally loud. The
 * meter learns how loud this player normally talks and evens out the microphone instead.
 */
class Microphone {
  /** Who needs it open right now. */
  private readonly users = new Set<string>();
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private gain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private output: MediaStreamAudioDestinationNode | null = null;
  private samples = new Float32Array(2048);
  private meter = new LoudnessMeter();
  private device = DEFAULT_DEVICE;
  private timer: ReturnType<typeof setInterval> | undefined;
  private measuredAt = 0;
  private savedAt = 0;
  private opening: Promise<void> | null = null;

  constructor() {
    useVoicePrefs.subscribe((now, before) => {
      if (now.microphone !== before.microphone && this.users.size > 0) {
        void this.start().catch(() => undefined);
      }
    });
  }

  /** The processed voice. The track stays the same when another microphone is chosen. */
  get track(): MediaStreamTrack | null {
    return this.output?.stream.getAudioTracks()[0] ?? null;
  }

  /** Open right now, for whoever asked. */
  get active(): boolean {
    return this.stream !== null;
  }

  /** 0…1, 0.5 = how this player normally talks, 0 = silent. */
  get level(): number {
    return this.stream ? this.meter.level : 0;
  }

  /** Asks for the microphone (inside a click). Rejects when it is refused or missing. */
  async open(user: string): Promise<void> {
    this.users.add(user);
    if (this.stream) return this.prepare(graph.context!);
    try {
      this.opening ??= this.start().finally(() => (this.opening = null));
      await this.opening;
    } catch (error) {
      this.users.delete(user);
      throw error;
    }
  }

  close(user: string) {
    this.users.delete(user);
    if (this.users.size === 0) this.stop();
  }

  private async start(): Promise<void> {
    const context = graph.unlock();
    if (!context) throw new Error('No Web Audio');
    const stream = await capture(useVoicePrefs.getState().microphone);
    if (this.users.size === 0) {
      // Closed while the browser was asking.
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    this.release();
    this.stream = stream;
    const input = stream.getAudioTracks()[0]!;
    // Unplugged: carry on with whatever the browser offers now.
    input.addEventListener('ended', () => {
      if (this.stream === stream) void this.start().catch(() => this.stop());
    });
    this.device = input.getSettings().deviceId ?? DEFAULT_DEVICE;
    this.meter = new LoudnessMeter(useVoicePrefs.getState().baselines[this.device]);

    this.prepare(context);
    this.gain!.gain.value = 10 ** (this.meter.gainDb / 20);
    this.source = context.createMediaStreamSource(stream);
    this.source.connect(this.gain!);
    this.source.connect(this.analyser!);
    clearInterval(this.timer);
    this.measuredAt = performance.now();
    this.timer = setInterval(() => this.measure(), TICK_MS);
  }

  /** Builds what does not depend on the device; renews the track if someone stopped it. */
  private prepare(context: AudioContext) {
    if (!this.gain || !this.limiter) {
      this.gain = context.createGain();
      this.limiter = new DynamicsCompressorNode(context, {
        threshold: -8,
        knee: 4,
        ratio: 14,
        attack: 0.002,
        release: 0.12,
      });
      this.gain.connect(this.limiter);
      this.analyser = new AnalyserNode(context, { fftSize: this.samples.length });
    }
    if (this.output && this.track?.readyState === 'live') return;
    this.limiter.disconnect();
    this.output = new MediaStreamAudioDestinationNode(context, {
      channelCount: 1,
      channelCountMode: 'explicit',
    });
    this.limiter.connect(this.output);
  }

  private measure() {
    const { analyser, gain } = this;
    if (!analyser || !gain || !graph.context) return;
    const now = performance.now();
    const seconds = Math.min(0.5, (now - this.measuredAt) / 1000);
    this.measuredAt = now;
    analyser.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (const x of this.samples) sum += x * x;
    const level = this.meter.push(10 * Math.log10(sum / this.samples.length), seconds);
    glide(gain.gain, 10 ** (this.meter.gainDb / 20), graph.context, 0.6);
    if (level > 0 && now - this.savedAt > 5000) {
      this.savedAt = now;
      voicePrefs.setBaseline(this.device, this.meter.baseline);
    }
  }

  /** Lets go of the device, keeps the way out. */
  private release() {
    clearInterval(this.timer);
    this.source?.disconnect();
    this.source = null;
    const stream = this.stream;
    this.stream = null;
    for (const track of stream?.getTracks() ?? []) track.stop();
  }

  private stop() {
    this.release();
    this.meter.level = 0;
  }
}

async function capture(device: string | null): Promise<MediaStream> {
  const audio: MediaTrackConstraints = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: false,
    channelCount: 1,
  };
  if (device) {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: { ...audio, deviceId: { exact: device } },
      });
    } catch (error) {
      // The chosen microphone is gone: use the default one. A refusal stays a refusal.
      if (error instanceof DOMException && error.name === 'NotAllowedError') throw error;
    }
  }
  return navigator.mediaDevices.getUserMedia({ audio });
}

export const microphone = new Microphone();
