/** `E2E_GPU=1` renders on the graphics card: much faster, and close to what players see. */
const RENDERING = process.env.E2E_GPU
  ? [
      '--enable-gpu',
      '--ignore-gpu-blocklist',
      ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []),
    ]
  : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

/**
 * Software WebGL (by default) so the 3D canvas renders on machines and CI runners without a GPU,
 * plus a fake microphone (auto-granted) for the voice smoke test.
 */
export const CHROMIUM_ARGS = [
  ...RENDERING,
  // Sound still runs, so tests can measure it, but nobody has to listen to it.
  '--mute-audio',
  '--use-fake-ui-for-media-stream',
  '--use-fake-device-for-media-stream',
];

/**
 * Optional installed browser channel, e.g. `msedge`. Playwright's bundled Chromium is
 * x64-only on Windows, so on Windows ARM64 it runs emulated and two software-rendered 3D
 * pages starve each other; the native ARM64 Edge (`E2E_CHANNEL=msedge`) does not.
 */
export const E2E_CHANNEL = process.env.E2E_CHANNEL || undefined;
