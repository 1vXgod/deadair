/**
 * Volume of one player for this listener, 0…2: the slider in the player list (percent), and
 * nothing at all when they are muted here or blocked.
 */
export function speakerVolume(options: {
  percent: number | undefined;
  locallyMuted: boolean | undefined;
  blocked: boolean | undefined;
}): number {
  if (options.locallyMuted || options.blocked) return 0;
  return (options.percent ?? 100) / 100;
}
