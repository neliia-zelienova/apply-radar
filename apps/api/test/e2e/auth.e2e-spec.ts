import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  CSRF,
  bearer,
  cookieFrom,
  createE2eApp,
  googleToken,
  resetDatabase,
  signIn,
  type E2eApp,
} from './helpers';

describe('Auth (e2e)', () => {
  let e2e: E2eApp;

  beforeAll(async () => {
    e2e = await createE2eApp();
  });
  beforeEach(() => resetDatabase(e2e.prisma));
  afterAll(() => e2e.app.close());

  describe('POST /api/auth/google', () => {
    it('signs in, creating the user once, and sets the refresh cookie', async () => {
      const { accessToken, res } = await signIn(e2e.http, 'ann');

      // Google was really asked (the stub sits on the client AuthService built).
      expect(e2e.verifyIdToken).toHaveBeenCalledWith(
        expect.objectContaining({
          idToken: googleToken('ann'),
          audience: 'e2e-google-client-id',
        }),
      );
      expect(accessToken).toEqual(expect.any(String));

      const { header } = cookieFrom(res);
      expect(header).toMatch(/; HttpOnly/);
      expect(header).toMatch(/; Secure/);
      expect(header).toMatch(/; SameSite=None/);
      expect(header).toMatch(/; Path=\//);
      expect(header).toMatch(/; Max-Age=2592000/);

      // Signing in again reuses the same user row.
      await signIn(e2e.http, 'ann');
      await expect(
        e2e.prisma.users.count({ where: { oauthId: 'ann' } }),
      ).resolves.toBe(1);
    });

    it('rejects a token Google refuses (401)', async () => {
      await request(e2e.http)
        .post('/api/auth/google')
        .send({ idToken: 'not-a-google-token' })
        .expect(401);
      await expect(e2e.prisma.users.count()).resolves.toBe(0);
    });

    it('returns an access token that unlocks protected routes', async () => {
      const { accessToken } = await signIn(e2e.http, 'ann');
      await request(e2e.http).get('/api/users/me').expect(401);
      await request(e2e.http)
        .get('/api/users/me')
        .set(bearer('not-a-jwt'))
        .expect(401);
      await request(e2e.http)
        .get('/api/users/me')
        .set(bearer(accessToken))
        .expect(200);
    });
  });

  describe('POST /api/auth/refresh', () => {
    it('needs the CSRF header even with a valid cookie (401)', async () => {
      const { cookie } = await signIn(e2e.http, 'ann');
      const res = await request(e2e.http)
        .post('/api/auth/refresh')
        .set('Cookie', cookie)
        .expect(401);
      expect((res.body as { message: string }).message).toBe(
        'Missing CSRF header',
      );
    });

    it('needs the refresh cookie (401)', async () => {
      await request(e2e.http).post('/api/auth/refresh').set(CSRF).expect(401);
    });

    it('issues a new access token and rotates the cookie', async () => {
      const { cookie } = await signIn(e2e.http, 'ann');

      const res = await request(e2e.http)
        .post('/api/auth/refresh')
        .set(CSRF)
        .set('Cookie', cookie)
        .expect(201);

      const { access_token } = res.body as { access_token: string };
      await request(e2e.http)
        .get('/api/users/me')
        .set(bearer(access_token))
        .expect(200);
      expect(cookieFrom(res).header).toMatch(/; HttpOnly/);
    });

    it('rejects the cookie of a deleted user (401)', async () => {
      const { accessToken, cookie } = await signIn(e2e.http, 'ann');
      await request(e2e.http)
        .delete('/api/users/me')
        .set(bearer(accessToken))
        .expect(200, { deleted: true });

      await request(e2e.http)
        .post('/api/auth/refresh')
        .set(CSRF)
        .set('Cookie', cookie)
        .expect(401);
    });
  });

  describe('POST /api/auth/logout', () => {
    it('needs the CSRF header (401)', async () => {
      await request(e2e.http).post('/api/auth/logout').expect(401);
    });

    it('clears the refresh cookie', async () => {
      const res = await request(e2e.http)
        .post('/api/auth/logout')
        .set(CSRF)
        .expect(200);
      expect(res.body).toEqual({ ok: true });
      expect(cookieFrom(res).header).toBe(
        'ar_rt=; HttpOnly; Path=/; SameSite=None; Secure; Max-Age=0',
      );
    });
  });
});
