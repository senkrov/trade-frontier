import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: false,
        ws: true,
      },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (norm.includes('node_modules/three/')) {
            return 'vendor-three';
          }
          if (norm.includes('/src/core/')) {
            return 'game-core';
          }
          if (norm.includes('/src/audio/')) {
            return 'game-audio';
          }
          if (norm.includes('/src/render/') || norm.includes('/src/ai/')) {
            return 'game-world';
          }
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    globals: false,
  },
});
