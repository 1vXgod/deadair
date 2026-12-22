import {
  BackSide,
  BoxGeometry,
  FrontSide,
  Mesh,
  MeshBasicMaterial,
  PMREMGenerator,
  Scene,
  type Texture,
  type WebGLRenderer,
} from 'three';

/**
 * What metal and wet floors reflect: a dark hall with a few coloured light panels.
 * Rendered once into a small prefiltered map.
 */
export function createEnvironment(renderer: WebGLRenderer): { texture: Texture; dispose(): void } {
  const scene = new Scene();
  const box = new BoxGeometry(1, 1, 1);
  const add = (
    color: string,
    power: number,
    size: [number, number, number],
    at: [number, number, number],
    inside = false,
  ) => {
    const material = new MeshBasicMaterial({ color, side: inside ? BackSide : FrontSide });
    material.color.multiplyScalar(power);
    const mesh = new Mesh(box, material);
    mesh.scale.set(...size);
    mesh.position.set(...at);
    scene.add(mesh);
  };
  add('#15161c', 1, [20, 8, 20], [0, 2, 0], true);
  add('#ff3a22', 7, [3.4, 0.15, 0.5], [-4, 5.7, -2]);
  add('#ff3a22', 5, [0.2, 0.6, 1.6], [-9.7, 3, 2]);
  add('#ffb060', 8, [1.1, 0.12, 1.1], [3, 5.7, 3]);
  add('#ffb060', 5, [1.4, 0.5, 0.2], [5, 3, -9.7]);
  add('#5a90ff', 7, [3, 0.15, 0.4], [4, 5.7, -5]);
  add('#5a90ff', 4, [0.2, 0.8, 2], [9.7, 2, -2]);
  add('#c8d4ff', 3, [2, 0.12, 0.4], [-2, 5.7, 6]);
  const generator = new PMREMGenerator(renderer);
  const target = generator.fromScene(scene, 0.03);
  generator.dispose();
  box.dispose();
  scene.traverse((o) => {
    if (o instanceof Mesh) (o.material as MeshBasicMaterial).dispose();
  });
  return { texture: target.texture, dispose: () => target.dispose() };
}
