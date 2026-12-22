import { glide, type AudioGraph } from './graph';

/** The one way a voice is heard right now. */
export type VoiceRoute = 'plain' | 'radio' | 'off';

/**
 * Everything one player's voice goes through on this computer. There is exactly one way in,
 * and one way out at a time: plain in the lobby and on the results screen, and only through
 * the walkie-talkie during a round.
 *
 *   source → player volume ┬→ plain gate → voice volume
 *                          └→ radio gate → RadioReceiver → voice volume
 */
export class VoiceChain {
  private readonly context: AudioContext;
  private readonly volume: GainNode;
  private readonly plain: GainNode;
  private readonly radio: GainNode;

  constructor(graph: AudioGraph, source: AudioNode, radio: RadioInput) {
    const context = graph.context!;
    this.context = context;
    this.volume = new GainNode(context, { gain: 0 });
    this.plain = new GainNode(context, { gain: 0 });
    this.radio = new GainNode(context, { gain: 0 });
    source.connect(this.volume);
    this.volume.connect(this.plain).connect(graph.voice);
    this.volume.connect(this.radio).connect(radio.input);
  }

  /** `volume` 0…2: what this listener set for the player; 0 = muted here or blocked. */
  update(volume: number, route: VoiceRoute) {
    glide(this.volume.gain, volume, this.context, 0.04);
    glide(this.plain.gain, route === 'plain' ? 1 : 0, this.context, 0.03);
    glide(this.radio.gain, route === 'radio' ? 1 : 0, this.context, 0.015);
  }

  dispose() {
    for (const node of [this.volume, this.plain, this.radio]) node.disconnect();
  }
}

interface RadioInput {
  readonly input: AudioNode;
}
