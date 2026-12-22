import type { Kit } from './kit';

/** Ceramic industrial fuse with brass caps and a red band. */
export function buildFuse(kit: Kit) {
  kit.cylinder('dark', '#e8dfc6', 0.062, 0.26, [0, 0, 0], { axis: 'x', sides: 16 });
  for (const s of [-1, 1]) {
    kit.cylinder('steel', '#d8a24a', 0.075, 0.09, [s * 0.15, 0, 0], { axis: 'x', sides: 16 });
    kit.box('steel', '#d8a24a', [0.08, 0.02, 0.06], [s * 0.225, 0, 0]);
  }
  kit.cylinder('paint', '#cf2f22', 0.0645, 0.07, [0, 0, 0], { axis: 'x', sides: 16 });
}
