import type { Kit } from './facility/kit';

// The parts of a facility worker, each around the joint it turns on. Fronts face +z, metres.

const SUIT = '#d9601a';
const SUIT_DARK = '#a84712';
const STRAP = '#22262d';
const GEAR = '#4b525d';
const BOOT = '#1b1e23';
/** Reflective tape: faintly visible even without a light on it. */
const TAPE = '#46504b';

/** The body from the hips up. `pack`: with the air bottles on the back. */
function torso(kit: Kit, pack: boolean) {
  kit.box('paint', SUIT, [0.46, 0.5, 0.28], [0, 0.34, 0], { bevel: 0.07 });
  kit.box('paint', SUIT_DARK, [0.4, 0.22, 0.26], [0, 0.04, 0], { bevel: 0.06 });
  kit.box('dark', STRAP, [0.44, 0.07, 0.3], [0, 0.12, 0], { bevel: 0.015 });
  kit.box('steel', '#a9afb9', [0.08, 0.06, 0.02], [0, 0.12, 0.155], { bevel: 0.008 });
  for (const s of [-1, 1]) {
    kit.box('dark', STRAP, [0.055, 0.46, 0.3], [s * 0.14, 0.36, 0], { bevel: 0.012 });
    kit.box('dark', STRAP, [0.1, 0.12, 0.06], [s * 0.17, 0.08, 0.15], { bevel: 0.015 });
    kit.sphere('paint', SUIT, 0.115, [s * 0.255, 0.5, 0]);
  }
  kit.box('glow', TAPE, [0.465, 0.035, 0.285], [0, 0.26, 0], { bevel: 0.01 });
  kit.cylinder('dark', STRAP, 0.07, 0.1, [0, 0.62, 0], { sides: 10 });
  if (!pack) return;
  kit.box('paint', GEAR, [0.34, 0.46, 0.14], [0, 0.36, -0.2], { bevel: 0.035 });
  for (const s of [-1, 1]) {
    kit.cylinder('paint', '#c9a227', 0.065, 0.42, [s * 0.085, 0.36, -0.31], { sides: 12 });
    kit.cylinder('steel', '#8b9099', 0.03, 0.06, [s * 0.085, 0.6, -0.31], { sides: 8 });
  }
  kit.box('dark', STRAP, [0.36, 0.05, 0.2], [0, 0.27, -0.27], { bevel: 0.01 });
}
export const buildTorso = (kit: Kit) => torso(kit, true);
/** Without the air pack, for somebody who leans against a wall. */
export const buildTorsoOnly = (kit: Kit) => torso(kit, false);

export function buildHead(kit: Kit) {
  kit.sphere('dark', '#c79a7b', 0.125, [0, 0.12, 0]);
  kit.box('dark', '#2b3037', [0.2, 0.13, 0.12], [0, 0.05, 0.075], { bevel: 0.035 });
  for (const s of [-1, 1]) {
    kit.cylinder('paint', GEAR, 0.05, 0.05, [s * 0.09, 0.03, 0.13], { axis: 'z', sides: 12 });
  }
  kit.box('glow', '#16303a', [0.2, 0.07, 0.03], [0, 0.145, 0.115], { bevel: 0.012 });
}

export function buildHelmet(kit: Kit, color: string) {
  kit.cylinder('paint', color, 0.165, 0.11, [0, 0.235, 0], { sides: 16, topRadius: 0.13 });
  kit.cylinder('paint', color, 0.13, 0.05, [0, 0.31, 0], { sides: 16, topRadius: 0.07 });
  kit.box('paint', color, [0.24, 0.025, 0.14], [0, 0.19, 0.13], { bevel: 0.01 });
  kit.box('paint', color, [0.04, 0.03, 0.26], [0, 0.325, 0], { bevel: 0.01 });
  kit.box('dark', STRAP, [0.08, 0.06, 0.05], [0, 0.245, 0.165], { bevel: 0.012 });
}

export function buildUpperArm(kit: Kit) {
  kit.box('paint', SUIT, [0.13, 0.32, 0.14], [0, -0.14, 0], { bevel: 0.04 });
}
export function buildForearm(kit: Kit) {
  kit.box('paint', SUIT, [0.115, 0.26, 0.12], [0, -0.12, 0], { bevel: 0.035 });
  kit.box('glow', TAPE, [0.12, 0.03, 0.125], [0, -0.18, 0], { bevel: 0.008 });
  kit.box('dark', BOOT, [0.105, 0.13, 0.13], [0, -0.3, 0.01], { bevel: 0.035 });
}
export function buildThigh(kit: Kit) {
  kit.box('paint', SUIT, [0.175, 0.44, 0.19], [0, -0.2, 0], { bevel: 0.05 });
}
export function buildShin(kit: Kit) {
  kit.box('paint', SUIT, [0.155, 0.36, 0.165], [0, -0.16, 0], { bevel: 0.045 });
  kit.box('glow', TAPE, [0.16, 0.035, 0.17], [0, -0.12, 0], { bevel: 0.008 });
  kit.box('dark', '#30353d', [0.13, 0.12, 0.05], [0, 0.02, 0.085], { bevel: 0.02 });
  kit.box('dark', BOOT, [0.17, 0.14, 0.3], [0, -0.37, 0.045], { bevel: 0.035 });
}
