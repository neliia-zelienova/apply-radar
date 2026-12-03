import { resolve } from 'node:path';
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

/**
 * E2E tests (test/e2e/**\/*.e2e-spec.ts): the real app against a local
 * Postgres given by E2E_DATABASE_URL (localhost only; the tests wipe it).
 *
 *   docker run -d --name apply-radar-e2e-pg -p 54329:5432 \
 *     -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=apply_radar_e2e postgres:16-alpine
 *   E2E_DATABASE_URL=postgresql://postgres:postgres@localhost:54329/apply_radar_e2e pnpm test:e2e
 */
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  resolve: {
    alias: { src: resolve(__dirname, 'src') },
  },
  test: {
    include: ['test/e2e/**/*.e2e-spec.ts'],
    environment: 'node',
    globalSetup: ['test/e2e/global-setup.ts'],
    setupFiles: ['test/e2e/setup-env.ts'],
    // One database: run files one after another; tests reset it in beforeEach.
    fileParallelism: false,
    testTimeout: 15_000,
    hookTimeout: 30_000,
  },
});
