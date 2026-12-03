import { applyE2eEnv } from './env';

// Runs before each e2e file is imported, i.e. before AppModule loads its config.
applyE2eEnv();
