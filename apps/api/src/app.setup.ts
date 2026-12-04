import { INestApplication, ValidationPipe } from '@nestjs/common';

/**
 * App-wide setup shared by main.ts and the e2e tests, so tests run the same
 * request pipeline as production.
 *
 * Validate request bodies/queries against their DTOs:
 * - whitelist: drop properties a DTO doesn't declare
 * - transform: build DTO instances (applies defaults and number conversion)
 */
export const configureApp = (app: INestApplication) => {
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  return app;
};
