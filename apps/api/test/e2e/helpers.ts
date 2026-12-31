import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { google } from 'googleapis';
import request from 'supertest';
import type { App } from 'supertest/types';
import { vi, type MockInstance } from 'vitest';
import { AppModule } from 'src/app.module';
import { configureApp } from 'src/app.setup';
import { AiService } from 'src/application/ai.service';
import { PrismaService } from 'src/prisma/prisma.service';

/** CSRF header the web app and extension send on every request. */
export const CSRF = { 'x-ar-ext': '1' } as const;

/**
 * Fake Google ID tokens: `google:<sub>` verifies as that user, anything else
 * is rejected the way google-auth-library rejects a bad token.
 */
export const googleToken = (sub: string) => `google:${sub}`;

/** The part of google-auth-library's verifyIdToken that AuthService uses. */
type VerifyIdToken = (options: {
  idToken: string;
  audience?: string;
}) => Promise<{ getPayload: () => Record<string, string> | undefined }>;

const fakeVerifyIdToken: VerifyIdToken = (options) => {
  const match = /^google:(.+)$/.exec(options.idToken);
  if (!match) {
    return Promise.reject(new Error('Wrong number of segments in token'));
  }
  const sub = match[1];
  return Promise.resolve({
    getPayload: () => ({
      sub,
      email: `${sub}@example.com`,
      name: sub,
      picture: `https://example.com/${sub}.png`,
    }),
  });
};

/**
 * Stubs verifyIdToken on the OAuth2 client prototype, so it also applies to
 * the client AuthService creates in its constructor.
 */
const stubGoogle = (): MockInstance<VerifyIdToken> => {
  const spy = vi.spyOn(
    google.auth.OAuth2.prototype as unknown as { verifyIdToken: VerifyIdToken },
    'verifyIdToken',
  );
  return spy.mockImplementation(fakeVerifyIdToken);
};

export type E2eApp = {
  app: INestApplication<App>;
  http: App;
  prisma: PrismaService;
  verifyIdToken: MockInstance<VerifyIdToken>;
};

/**
 * The real AppModule against the e2e database, with the same setup as
 * main.ts. Google sign-in is stubbed and the AI service is disabled (no
 * network, no API costs).
 */
export const createE2eApp = async (): Promise<E2eApp> => {
  const verifyIdToken = stubGoogle();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AiService)
    .useValue({ isConfigured: false })
    .compile();

  const app = moduleRef.createNestApplication<INestApplication<App>>();
  configureApp(app);
  await app.init();

  return {
    app,
    http: app.getHttpServer(),
    prisma: app.get(PrismaService),
    verifyIdToken,
  };
};

/** Empties every table the tests write to (keeps the migrations table). */
export const resetDatabase = async (prisma: PrismaService) => {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE job_search_shares, api_tokens, application_status_changes, application_interviews, user_applications, interviews, applications, job_searches, users, pages CASCADE',
  );
};

/** The `name=value` pair of a cookie from a response's Set-Cookie header. */
export const cookieFrom = (
  res: request.Response,
  name = 'ar_rt',
): { pair: string; header: string } => {
  const raw: unknown = res.headers['set-cookie'];
  const all = Array.isArray(raw)
    ? raw.filter((c): c is string => typeof c === 'string')
    : typeof raw === 'string'
      ? [raw]
      : [];
  const header = all.find((c) => c.startsWith(`${name}=`));
  if (!header) throw new Error(`No ${name} cookie in: ${all.join(' | ')}`);
  return { pair: header.split(';')[0], header };
};

/**
 * Signs in as the Google user `sub`. Returns the access token and the refresh
 * cookie pair. The cookie is Secure and supertest talks plain HTTP, so callers
 * send it back explicitly in a Cookie header.
 */
export const signIn = async (
  http: App,
  sub: string,
): Promise<{ accessToken: string; cookie: string; res: request.Response }> => {
  const res = await request(http)
    .post('/api/auth/google')
    .send({ idToken: googleToken(sub) })
    .expect(201);
  const body = res.body as { access_token: string };
  return { accessToken: body.access_token, cookie: cookieFrom(res).pair, res };
};

/** `Authorization` header for an access token. */
export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
