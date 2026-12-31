/**
 * E2E environment, shared by the global setup (migrations) and each test
 * file (app). Everything the app reads is set here, so a local run behaves
 * like CI: ConfigModule and dotenv never override values that already exist,
 * so nothing from apps/api/.env leaks in for these keys.
 */

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * The e2e database URL, refusing anything that isn't a local Postgres:
 * the tests truncate tables, so they must never reach Neon.
 */
export const e2eDatabaseUrl = (): string => {
  const raw = process.env.E2E_DATABASE_URL;
  if (!raw) {
    throw new Error(
      'Set E2E_DATABASE_URL to a local Postgres, e.g. ' +
        'postgresql://postgres:postgres@localhost:54329/apply_radar_e2e',
    );
  }
  const host = new URL(raw).hostname;
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(
      `E2E_DATABASE_URL must point at localhost (got host "${host}"): ` +
        'e2e tests wipe the database.',
    );
  }
  return raw;
};

export const E2E_ENV = {
  JWT_SECRET: 'e2e-access-secret',
  JWT_REFRESH_SECRET: 'e2e-refresh-secret',
  JWT_EXPIRES_IN: '15m',
  JWT_REFRESH_EXPIRES_IN: '30d',
  GOOGLE_CLIENT_ID: 'e2e-google-client-id',
  ANTHROPIC_API_KEY: 'e2e-not-used',
  REFRESH_COOKIE_NAME: 'ar_rt',
  REFRESH_CSRF_HEADER_NAME: 'x-ar-ext',
  REFRESH_CSRF_HEADER_VALUE: '1',
  PUBLIC_WEB_URL: 'https://blipfer.test',
};

/** Points the app at the e2e database and sets every other variable it reads. */
export const applyE2eEnv = () => {
  Object.assign(process.env, E2E_ENV, { DATABASE_URL: e2eDatabaseUrl() });
};
