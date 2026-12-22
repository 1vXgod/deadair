import { chromium, firefox, type Browser } from '@playwright/test';
import { CHROMIUM_ARGS, E2E_CHANNEL } from './chromium-args.js';

/**
 * A browser of its own for another player: two 3D pages sharing one GPU process starve each
 * other on small machines. `name`: firefox, or an installed Chromium such as msedge.
 */
export function launchBrowser(name = E2E_CHANNEL): Promise<Browser> {
  if (name === 'firefox') {
    return firefox.launch({
      // Not the Chrome channel of the first player.
      channel: '',
      firefoxUserPrefs: {
        // A fake microphone that never asks, and no sound from the speakers.
        'media.navigator.streams.fake': true,
        'media.navigator.permission.disabled': true,
        'media.volume_scale': '0.0',
        'webgl.force-enabled': true,
      },
    });
  }
  return chromium.launch({ args: CHROMIUM_ARGS, ...(name ? { channel: name } : {}) });
}
