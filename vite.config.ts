import { defineConfig } from 'vitest/config';

const RENDER_SHARED_SUFFIXES = [
  '/src/render/quackShader.ts',
  '/src/render/lightingSystem.ts',
  '/src/render/islandBuilder.ts',
  '/src/render/assetRegistry.ts',
] as const;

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
            if (norm.includes('/three/build/three.core.')) {
              return 'vendor-three-core';
            }
            return 'vendor-three-addons';
          }
          if (norm.includes('/src/core/')) {
            return 'game-core';
          }
          if (norm.includes('/src/audio/')) {
            return 'game-audio';
          }
          if (norm.includes('/src/ai/')) {
            return 'game-ai';
          }
          if (norm.includes('/src/render/')) {
            if (
              norm.endsWith('/src/render/worldScene.ts') ||
              norm.endsWith('/src/render/index.ts')
            ) {
              return 'game-scene';
            }
            if (RENDER_SHARED_SUFFIXES.some((suffix) => norm.endsWith(suffix))) {
              return 'game-render-shared';
            }
            return 'game-env';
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
