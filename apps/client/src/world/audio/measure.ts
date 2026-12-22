/** What comes out of a node over a while: for the sound test page and the browser tests. */
export interface Measured {
  /** RMS per ear. */
  left: number;
  right: number;
  /** Highest sample. */
  peak: number;
  /** Share of the energy above 1 kHz, 0…1: low = muffled. */
  bright: number;
}

const SIZE = 2048;
const BRIGHT_HZ = 1_000;

/** Taps a node (stereo) and returns a function that reads it for `ms`. */
export function listenTo(node: AudioNode): {
  read: (ms: number) => Promise<Measured>;
  stop: () => void;
} {
  const { context } = node;
  const splitter = new ChannelSplitterNode(context, { numberOfOutputs: 2 });
  // Mono sources must reach both sides.
  const stereo = new GainNode(context, { channelCount: 2, channelCountMode: 'explicit' });
  const ears = [0, 1].map((i) => {
    const analyser = new AnalyserNode(context, { fftSize: SIZE, smoothingTimeConstant: 0 });
    splitter.connect(analyser, i);
    return analyser;
  });
  node.connect(stereo).connect(splitter);
  const samples = new Float32Array(SIZE);
  const spectrum = new Float32Array(SIZE / 2);

  return {
    async read(ms) {
      const power = [0, 0];
      let peak = 0;
      let high = 0;
      let all = 0;
      let n = 0;
      const end = performance.now() + ms;
      do {
        await new Promise((resolve) => setTimeout(resolve, (1000 * SIZE) / context.sampleRate));
        for (const [i, ear] of ears.entries()) {
          ear.getFloatTimeDomainData(samples);
          let sum = 0;
          for (const x of samples) {
            sum += x * x;
            peak = Math.max(peak, Math.abs(x));
          }
          power[i]! += sum / SIZE;
          ear.getFloatFrequencyData(spectrum);
          for (const [k, db] of spectrum.entries()) {
            if (!Number.isFinite(db)) continue;
            const energy = 10 ** (db / 10);
            all += energy;
            if ((k * context.sampleRate) / SIZE > BRIGHT_HZ) high += energy;
          }
        }
        n++;
      } while (performance.now() < end);
      return {
        left: Math.sqrt(power[0]! / n),
        right: Math.sqrt(power[1]! / n),
        peak,
        bright: all > 0 ? high / all : 0,
      };
    },
    stop() {
      node.disconnect(stereo);
    },
  };
}
