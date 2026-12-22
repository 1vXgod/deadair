import { VOICE_FULL_VOLUME_DISTANCE, VOICE_SILENT_DISTANCE } from '@deadair/shared';

/**
 * Proximity voice volume: 1 within 3 m, falling linearly to 0 at 25 m. This is the
 * same curve as a Web Audio PannerNode with distanceModel "linear", refDistance 3,
 * maxDistance 25 and rolloffFactor 1, which is what the voice graph uses; this
 * function exists for the UI and for tests.
 */
export function proximityGain(distance: number): number {
  if (distance <= VOICE_FULL_VOLUME_DISTANCE) return 1;
  if (distance >= VOICE_SILENT_DISTANCE) return 0;
  return (
    1 -
    (distance - VOICE_FULL_VOLUME_DISTANCE) / (VOICE_SILENT_DISTANCE - VOICE_FULL_VOLUME_DISTANCE)
  );
}

export const PANNER_SETTINGS: Partial<PannerOptions> = {
  panningModel: 'HRTF',
  distanceModel: 'linear',
  refDistance: VOICE_FULL_VOLUME_DISTANCE,
  maxDistance: VOICE_SILENT_DISTANCE,
  rolloffFactor: 1,
};

/**
 * Final gain for one remote speaker, before distance: master volume (0-100), the
 * per-player volume from the player list (0-100), and local mute / block.
 */
export function speakerGain(options: {
  masterVolume: number;
  playerVolume: number;
  locallyMuted: boolean;
  blocked: boolean;
}): number {
  if (options.locallyMuted || options.blocked) return 0;
  return (options.masterVolume / 100) * (options.playerVolume / 100);
}

/** What closed steel doors do to a voice: mostly low end left, and quieter per door. */
export function muffle(closedDoors: number): { cutoff: number; gain: number } {
  if (closedDoors <= 0) return { cutoff: 20_000, gain: 1 };
  return { cutoff: 520 / closedDoors, gain: 0.55 ** closedDoors };
}
