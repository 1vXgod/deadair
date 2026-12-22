import type { Kit } from './kit';

/** A flashlight lying along z, its glass at +z, 0.27 m long. */
export function buildTorch(kit: Kit) {
  kit.cylinder('dark', '#2b3037', 0.028, 0.2, [0, 0, 0], { axis: 'z', sides: 12 });
  for (const z of [-0.06, -0.035, -0.01])
    kit.cylinder('dark', '#1b1e23', 0.0305, 0.012, [0, 0, z], { axis: 'z', sides: 12 });
  kit.cylinder('dark', '#3a3f48', 0.045, 0.06, [0, 0, 0.12], { axis: 'z', sides: 14 });
  kit.cylinder('steel', '#8b9099', 0.047, 0.012, [0, 0, 0.15], { axis: 'z', sides: 14 });
  kit.box('dark', '#b3261c', [0.016, 0.012, 0.03], [0, 0.03, 0.05], { bevel: 0.004 });
}

/** The glass: only while it shines. */
export function buildTorchGlass(kit: Kit) {
  kit.cylinder('glow', '#fff1d8', 0.04, 0.004, [0, 0, 0.156], { axis: 'z', sides: 14 });
}
