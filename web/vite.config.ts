import { defineConfig } from 'vite';

import { cityAssets } from './build/city-assets.mjs';

export default defineConfig({
  plugins: [cityAssets()],
  base: './',
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
        },
      },
    },
  },
});
