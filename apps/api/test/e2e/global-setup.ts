import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { e2eDatabaseUrl } from './env';

/**
 * Runs once before all e2e files: applies the committed migrations to the
 * (local, checked) e2e database, the same way the deploy does in production.
 * A broken migration fails the whole suite here.
 */
export default function setup() {
  const databaseUrl = e2eDatabaseUrl();
  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    cwd: resolve(__dirname, '../..'),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: 'inherit',
  });
}
