import {
  INestApplication,
  RequestMethod,
  ValidationPipe,
} from '@nestjs/common';
import { PUBLIC_SHARE_PATHS } from './share/public-share.controller';

/**
 * App-wide setup shared by main.ts and the e2e tests, so tests run the same
 * request pipeline as production.
 *
 * Validate request bodies/queries against their DTOs:
 * - whitelist: drop properties a DTO doesn't declare
 * - transform: build DTO instances (applies defaults and number conversion)
 *
 * Everything is under /api, except the public share pages (/r/<code>), which
 * Firebase Hosting serves on the web app's host for link previews.
 */
export const configureApp = (app: INestApplication) => {
  app.setGlobalPrefix('api', {
    exclude: PUBLIC_SHARE_PATHS.map((path) => ({
      path,
      method: RequestMethod.GET,
    })),
  });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  return app;
};
