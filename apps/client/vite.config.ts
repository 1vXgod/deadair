import react from '@vitejs/plugin-react';
import { defaultClientConditions, defineConfig, loadEnv, type ProxyOptions } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // The browser talks to the API through this proxy, so cookies and requests are
  // same-origin in development (no CORS needed).
  const apiProxy: ProxyOptions = {
    target: env.API_PROXY_TARGET || 'http://127.0.0.1:3101',
    changeOrigin: false,
    ws: true,
    rewrite: (path) => path.replace(/^\/api/, ''),
  };

  return {
    plugins: [react()],
    ...(env.VITE_CACHE_DIR ? { cacheDir: env.VITE_CACHE_DIR } : {}),
    resolve: {
      // Use the TypeScript source of workspace packages (see "@deadair/source" exports).
      conditions: ['@deadair/source', ...defaultClientConditions],
    },
    server: {
      port: Number(env.CLIENT_PORT) || 5273,
      strictPort: true,
      // Compile the 3D world (three.js, Rapier) at startup, not on the first visit.
      warmup: { clientFiles: ['./src/world/WorldPage.tsx'] },
      proxy: { '/api': apiProxy },
    },
    preview: {
      port: 4173,
      strictPort: true,
      proxy: { '/api': apiProxy },
    },
    build: {
      target: 'es2022',
      sourcemap: true,
      // The 3D engine (three, rapier with its inlined WASM) is a lazy chunk loaded by /play.
      chunkSizeWarningLimit: 4000,
    },
  };
});
