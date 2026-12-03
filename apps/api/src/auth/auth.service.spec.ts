import { describe, it, expect, beforeEach, vi } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { UsersService } from 'src/users/users.service';
import { AuthService } from './auth.service';

const ACCESS_SECRET = 'test-jwt-secret';
const REFRESH_SECRET = 'test-refresh-secret';

const GOOGLE_PROFILE = {
  sub: 'google-sub-1',
  email: 'ann@example.com',
  name: 'Ann',
  picture: 'https://example.com/ann.png',
};
const DB_USER = { id: 'user-uuid-1', oauthId: GOOGLE_PROFILE.sub };

type Env = Record<string, string | undefined>;

/**
 * AuthService with a real JwtService (tokens are really signed/verified),
 * a mocked UsersService and Google's verifyIdToken stubbed on the instance.
 */
const setup = (env: Env = {}) => {
  const values: Env = {
    GOOGLE_CLIENT_ID: 'test-google-client-id',
    JWT_SECRET: ACCESS_SECRET,
    JWT_REFRESH_SECRET: REFRESH_SECRET,
    ...env,
  };
  const config = {
    get: vi.fn((key: string) => values[key]),
  } as unknown as ConfigService;
  const jwt = new JwtService({ secret: ACCESS_SECRET });
  const users = {
    createUser: vi.fn().mockResolvedValue(DB_USER),
    findUserByOauthId: vi.fn().mockResolvedValue(DB_USER),
  };
  const service = new AuthService(
    jwt,
    users as unknown as UsersService,
    config,
  );
  const client = (
    service as unknown as {
      client: { verifyIdToken: (...args: unknown[]) => Promise<unknown> };
    }
  ).client;
  const verifyIdToken = vi
    .spyOn(client, 'verifyIdToken')
    .mockResolvedValue({ getPayload: () => GOOGLE_PROFILE });
  return { service, jwt, users, verifyIdToken };
};

const req = (headers: Record<string, string>) =>
  ({ headers }) as unknown as Request;

/** Value of a cookie inside a Set-Cookie string. */
const cookieValue = (setCookie: string, name = 'ar_rt') => {
  const match = new RegExp(`^${name}=([^;]*)`).exec(setCookie);
  if (!match) throw new Error(`no ${name} cookie in: ${setCookie}`);
  return decodeURIComponent(match[1]);
};

describe('AuthService', () => {
  beforeEach(() => {
    // validateGoogleToken logs rejected tokens; keep test output clean.
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('fails fast without GOOGLE_CLIENT_ID', () => {
    expect(() => setup({ GOOGLE_CLIENT_ID: undefined })).toThrow(
      'Missing GOOGLE_CLIENT_ID',
    );
  });

  describe('assertCsrfHeader (refresh, logout)', () => {
    it('accepts the header the apps send', () => {
      const { service } = setup();
      expect(() =>
        service.assertCsrfHeader(req({ 'x-ar-ext': '1' })),
      ).not.toThrow();
    });

    it('rejects a request without it (e.g. a cross-site form POST)', () => {
      const { service } = setup();
      expect(() => service.assertCsrfHeader(req({}))).toThrow(
        UnauthorizedException,
      );
    });

    it('rejects a wrong value', () => {
      const { service } = setup();
      expect(() => service.assertCsrfHeader(req({ 'x-ar-ext': '0' }))).toThrow(
        UnauthorizedException,
      );
    });

    it('uses the configured header name and value', () => {
      const { service } = setup({
        REFRESH_CSRF_HEADER_NAME: 'X-Custom',
        REFRESH_CSRF_HEADER_VALUE: 'yes',
      });
      expect(() =>
        service.assertCsrfHeader(req({ 'x-custom': 'yes' })),
      ).not.toThrow();
      expect(() => service.assertCsrfHeader(req({ 'x-ar-ext': '1' }))).toThrow(
        UnauthorizedException,
      );
    });
  });

  describe('googleLogin', () => {
    it('verifies the ID token against our client id', async () => {
      const { service, verifyIdToken } = setup();
      await service.googleLogin('google-id-token');
      expect(verifyIdToken).toHaveBeenCalledWith({
        idToken: 'google-id-token',
        audience: 'test-google-client-id',
      });
    });

    it('creates (or finds) the user and returns an access token with the profile', async () => {
      const { service, jwt, users } = setup();
      const { access_token } = await service.googleLogin('google-id-token');

      expect(users.createUser).toHaveBeenCalledWith(GOOGLE_PROFILE.sub);
      expect(jwt.verify(access_token)).toMatchObject({
        sub: DB_USER.id,
        userId: DB_USER.id,
        email: GOOGLE_PROFILE.email,
        name: GOOGLE_PROFILE.name,
        picture: GOOGLE_PROFILE.picture,
      });
    });

    it('sets an HttpOnly, Secure, SameSite=None refresh cookie (30 days by default)', async () => {
      const { service } = setup();
      const { refresh_cookie } = await service.googleLogin('google-id-token');

      expect(refresh_cookie.split('; ').slice(1)).toEqual([
        'HttpOnly',
        'Path=/',
        'SameSite=None',
        'Secure',
        `Max-Age=${30 * 24 * 3600}`,
      ]);
    });

    it('signs the refresh token with the refresh secret, carrying the profile', async () => {
      const { service, jwt } = setup();
      const { refresh_cookie } = await service.googleLogin('google-id-token');
      const token = cookieValue(refresh_cookie);

      // Not valid as an access token.
      expect(() => {
        jwt.verify(token);
      }).toThrow();
      expect(jwt.verify(token, { secret: REFRESH_SECRET })).toMatchObject({
        sub: GOOGLE_PROFILE.sub,
        type: 'refresh',
        email: GOOGLE_PROFILE.email,
        name: GOOGLE_PROFILE.name,
      });
    });

    it('falls back to JWT_SECRET when JWT_REFRESH_SECRET is not set', async () => {
      const { service, jwt } = setup({ JWT_REFRESH_SECRET: undefined });
      const { refresh_cookie } = await service.googleLogin('google-id-token');
      expect(jwt.verify(cookieValue(refresh_cookie))).toMatchObject({
        type: 'refresh',
      });
    });

    it('uses the configured cookie name', async () => {
      const { service } = setup({ REFRESH_COOKIE_NAME: '__session' });
      const { refresh_cookie } = await service.googleLogin('google-id-token');
      expect(refresh_cookie.startsWith('__session=')).toBe(true);
    });

    it.each([
      ['15m', 900],
      ['2h', 7200],
      ['7d', 604800],
      ['3600', 3600],
      ['not-a-duration', 30 * 24 * 3600],
    ])(
      'Max-Age follows JWT_REFRESH_EXPIRES_IN=%s',
      async (expiresIn, maxAge) => {
        const { service, jwt } = setup({ JWT_REFRESH_EXPIRES_IN: expiresIn });
        // Only the cookie is under test; jsonwebtoken rejects some of these values.
        vi.spyOn(jwt, 'sign').mockReturnValue('signed');
        const { refresh_cookie } = await service.googleLogin('google-id-token');
        expect(refresh_cookie).toContain(`Max-Age=${maxAge}`);
      },
    );

    it('rejects a token Google refuses (401)', async () => {
      const { service, verifyIdToken, users } = setup();
      verifyIdToken.mockRejectedValue(new Error('Wrong recipient'));
      await expect(service.googleLogin('bad')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(users.createUser).not.toHaveBeenCalled();
    });

    it('rejects a ticket without a payload (401)', async () => {
      const { service, verifyIdToken } = setup();
      verifyIdToken.mockResolvedValue({ getPayload: () => undefined });
      await expect(service.googleLogin('empty')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });
  });

  describe('refresh', () => {
    /** A request carrying the CSRF header and the given Cookie header. */
    const refreshReq = (cookie: string) => req({ 'x-ar-ext': '1', cookie });

    const signRefresh = (jwt: JwtService, claims: object) =>
      jwt.sign(claims, { secret: REFRESH_SECRET, expiresIn: '1h' });

    it('requires the CSRF header', async () => {
      const { service } = setup();
      await expect(service.refresh(req({}))).rejects.toThrow(
        'Missing CSRF header',
      );
    });

    it('requires the refresh cookie', async () => {
      const { service } = setup();
      await expect(
        service.refresh(refreshReq('other=1; theme=dark')),
      ).rejects.toThrow('Missing refresh token');
    });

    it('rejects a token signed with another secret', async () => {
      const { service, jwt } = setup();
      const forged = jwt.sign(
        { sub: DB_USER.oauthId, type: 'refresh' },
        { secret: 'attacker-secret' },
      );
      await expect(
        service.refresh(refreshReq(`ar_rt=${forged}`)),
      ).rejects.toThrow('Invalid refresh token');
    });

    it('rejects a token without type=refresh', async () => {
      const { service, jwt } = setup();
      const notRefresh = signRefresh(jwt, { sub: DB_USER.oauthId });
      await expect(
        service.refresh(refreshReq(`ar_rt=${notRefresh}`)),
      ).rejects.toThrow('Invalid refresh token');
    });

    it('rejects a user that no longer exists', async () => {
      const { service, jwt, users } = setup();
      users.findUserByOauthId.mockResolvedValue(null);
      const token = signRefresh(jwt, { sub: 'gone', type: 'refresh' });
      await expect(
        service.refresh(refreshReq(`ar_rt=${token}`)),
      ).rejects.toThrow('User not found');
    });

    it('treats a lookup failure as an unknown user (401)', async () => {
      const { service, jwt, users } = setup();
      users.findUserByOauthId.mockRejectedValue(new Error('db down'));
      const token = signRefresh(jwt, { sub: DB_USER.oauthId, type: 'refresh' });
      await expect(
        service.refresh(refreshReq(`ar_rt=${token}`)),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('issues a new access token with the profile and rotates the cookie', async () => {
      const { service, jwt, users } = setup();
      const token = signRefresh(jwt, {
        sub: DB_USER.oauthId,
        type: 'refresh',
        email: GOOGLE_PROFILE.email,
        name: GOOGLE_PROFILE.name,
        picture: GOOGLE_PROFILE.picture,
      });

      const { access_token, refresh_cookie } = await service.refresh(
        refreshReq(`theme=dark; ar_rt=${encodeURIComponent(token)}`),
      );

      expect(users.findUserByOauthId).toHaveBeenCalledWith(DB_USER.oauthId);
      expect(jwt.verify(access_token)).toMatchObject({
        sub: DB_USER.id,
        userId: DB_USER.id,
        email: GOOGLE_PROFILE.email,
        name: GOOGLE_PROFILE.name,
      });
      expect(
        jwt.verify(cookieValue(refresh_cookie), { secret: REFRESH_SECRET }),
      ).toMatchObject({
        sub: DB_USER.oauthId,
        type: 'refresh',
        email: GOOGLE_PROFILE.email,
      });
    });
  });

  it('buildClearedRefreshCookie expires the cookie with the same attributes', () => {
    const { service } = setup({ REFRESH_COOKIE_NAME: '__session' });
    expect(service.buildClearedRefreshCookie()).toBe(
      '__session=; HttpOnly; Path=/; SameSite=None; Secure; Max-Age=0',
    );
  });
});
