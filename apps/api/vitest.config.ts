import { resolve } from 'node:path';
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

/**
 * Unit tests (src/**\/*.spec.ts).
 *
 * swc compiles the TypeScript instead of esbuild because Nest's dependency
 * injection needs `emitDecoratorMetadata`, which esbuild doesn't support.
 */
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  resolve: {
    // The code imports `src/...` (tsconfig baseUrl).
    alias: { src: resolve(__dirname, 'src') },
  },
  test: {
    include: ['src/**/*.spec.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: [
        'src/generated/**',
        'src/**/*.spec.ts',
        'src/main.ts',
        'src/**/*.module.ts',
        'src/common/pagination/pagination.example.ts',
      ],
      reportsDirectory: 'coverage',
    },
  },
});
