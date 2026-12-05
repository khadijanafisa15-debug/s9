import { s9SandboxLibs } from '@s9/wasm-sandbox/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Cross-origin isolation enables SharedArrayBuffer for WebContainers. `credentialless` (instead of
// `require-corp`) keeps esm.sh / Tailwind CDN subresources working inside the preview iframe.
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
};

export default defineConfig({
  plugins: [react(), s9SandboxLibs()],
  server: { headers: isolationHeaders },
  preview: { headers: isolationHeaders },
  worker: { format: 'es', plugins: () => [s9SandboxLibs()] },
  optimizeDeps: { include: ['esbuild-wasm', 'typescript'], exclude: ['@webcontainer/api'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 6000 },
  test: {
    environment: 'jsdom',
    setupFiles: ['./test/setup.ts'],
    include: ['test/**/*.test.{ts,tsx}'],
    alias: { 'esbuild-wasm': new URL('./test/esbuild-stub.ts', import.meta.url).pathname },
  },
});
