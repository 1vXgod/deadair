import type { Kit } from './kit';

// Everything around the walkie-talkies. Fronts face +z, metres.

/** The handset itself, standing upright, 0.2 m without the aerial. */
export function buildHandset(kit: Kit) {
  kit.box('paint', '#c99712', [0.066, 0.15, 0.036], [0, 0, 0], { bevel: 0.009 });
  kit.box('dark', '#1b1e23', [0.07, 0.05, 0.04], [0, -0.052, 0], { bevel: 0.009 });
  kit.box('dark', '#14171b', [0.05, 0.052, 0.006], [0, 0.036, 0.018], { bevel: 0.002 });
  for (let i = 0; i < 4; i++)
    kit.box('steel', '#4a4f58', [0.042, 0.004, 0.004], [0, 0.019 + i * 0.011, 0.0215], {
      bevel: 0,
    });
  kit.box('dark', '#b3261c', [0.006, 0.034, 0.018], [-0.0345, 0.03, 0], { bevel: 0.002 });
  kit.cylinder('dark', '#1b1e23', 0.0075, 0.13, [0.02, 0.138, 0], { sides: 8, topRadius: 0.005 });
  kit.cylinder('dark', '#2b3037', 0.0095, 0.02, [-0.016, 0.084, 0], { sides: 10 });
}

/** Wall charging station: a dock for one radio between two transformers, under a hood. */
export function buildStation(kit: Kit) {
  kit.box('paint', '#3a4657', [0.62, 0.76, 0.05], [0, 0, 0.025], { bevel: 0.015 });
  kit.box('paint', '#2b3340', [0.58, 0.13, 0.19], [0, 0.31, 0.11], { bevel: 0.02 });
  for (const side of [-1, 1]) {
    kit.box('paint', '#59616e', [0.1, 0.36, 0.1], [side * 0.225, 0.02, 0.09], { bevel: 0.012 });
    for (let i = 0; i < 6; i++)
      kit.box('dark', '#20242a', [0.106, 0.014, 0.106], [side * 0.225, -0.1 + i * 0.048, 0.091], {
        bevel: 0,
      });
  }
  // The dock with its two contacts.
  kit.box('dark', '#15181c', [0.5, 0.1, 0.18], [0, -0.25, 0.12], { bevel: 0.02 });
  kit.box('hazard', '#ffffff', [0.52, 0.03, 0.182], [0, -0.315, 0.12], { bevel: 0.004 });
  kit.box('dark', '#2b3037', [0.14, 0.05, 0.11], [0, -0.19, 0.125], { bevel: 0.01 });
  for (const x of [-0.022, 0.022])
    kit.box('steel', '#8b9099', [0.012, 0.05, 0.02], [x, -0.155, 0.11], { bevel: 0.002 });
  // The supply cable comes out of the wall rail.
  kit.pipe('dark', '#20242a', 0.016, [
    [0.24, -0.32, 0.04],
    [0.24, -0.5, 0.04],
  ]);
}

/** The work light under the hood: only with power. */
export function buildStationLight(kit: Kit) {
  kit.box('glow', '#2c9c63', [0.52, 0.016, 0.07], [0, 0.24, 0.12], { bevel: 0 });
}
