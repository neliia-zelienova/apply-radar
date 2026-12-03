import { NestFactory } from '@nestjs/core';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import fs from 'node:fs';

/**
 * Validate request bodies/queries against their DTOs:
 * - whitelist: drop properties a DTO doesn't declare
 * - transform: build DTO instances (applies defaults and number conversion)
 */
const useValidation = (app: INestApplication) =>
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));

async function bootstrap() {
  const httpsPort = process.env.HTTPS_PORT;
  const httpsKeyPath = (process.env.HTTPS_KEY_PATH ?? '').trim();
  const httpsCertPath = (process.env.HTTPS_CERT_PATH ?? '').trim();

  const tls =
    httpsPort && httpsKeyPath && httpsCertPath
      ? {
          key: fs.readFileSync(httpsKeyPath),
          cert: fs.readFileSync(httpsCertPath),
        }
      : undefined;

  const app = await NestFactory.create(AppModule);
  useValidation(app);

  const nodeEnv = process.env.NODE_ENV ?? 'development';
  const isProduction = nodeEnv === 'production';

  // CORS notes:
  // - With credentials:true, browsers will *not* accept Access-Control-Allow-Origin: *.
  // - Using '*' (mapped to `origin: true`) effectively reflects any Origin, which is risky
  //   once auth/cookies are involved.
  //
  // Prefer an explicit allowlist via CORS_ORIGINS.
  // Example:
  //   CORS_ORIGINS=http://localhost:5173,chrome-extension://<EXTENSION_ID>
  const corsOriginsEnv = (process.env.CORS_ORIGINS ?? '').trim();
  const allowedOrigins = corsOriginsEnv
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (allowedOrigins.length > 0) {
    app.enableCors({
      origin: allowedOrigins,
      credentials: true,
    });
  } else if (!isProduction) {
    // Safe-ish defaults for local development only.
    app.enableCors({
      origin: [
        'http://localhost:5173',
        'http://127.0.0.1:5173',
        'http://localhost:3000',
        'http://127.0.0.1:3000',
      ],
      credentials: true,
    });
  }

  const port = process.env.PORT ?? 3010;
  await app.listen(port);

  if (tls && httpsPort) {
    // In addition to the main HTTP listener, start an HTTPS listener on a separate port.
    // This is useful in dev because SameSite=None cookies require Secure.
    const httpsApp = await NestFactory.create(AppModule, {
      httpsOptions: tls,
    });
    useValidation(httpsApp);

    if (allowedOrigins.length > 0) {
      httpsApp.enableCors({
        origin: allowedOrigins,
        credentials: true,
      });
    } else if (!isProduction) {
      httpsApp.enableCors({
        origin: [
          'http://localhost:5173',
          'http://127.0.0.1:5173',
          'http://localhost:3000',
          'http://127.0.0.1:3000',
        ],
        credentials: true,
      });
    }

    await httpsApp.listen(Number(httpsPort));
  }
}
void bootstrap();
