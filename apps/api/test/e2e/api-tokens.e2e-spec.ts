import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ApiTokensService } from 'src/api-tokens/api-tokens.service';
import {
  bearer,
  createE2eApp,
  resetDatabase,
  signIn,
  type E2eApp,
} from './helpers';

type Token = {
  id: string;
  name: string;
  scope: 'READ' | 'WRITE';
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  token?: string;
};

describe('API tokens (e2e)', () => {
  let e2e: E2eApp;
  let ann: Record<string, string>;
  let bob: Record<string, string>;

  const create = async (
    auth: Record<string, string>,
    body: object,
    status = 201,
  ) =>
    (
      await request(e2e.http)
        .post('/api/users/me/tokens')
        .set(auth)
        .send(body)
        .expect(status)
    ).body as Token;
  const list = async (auth: Record<string, string>) =>
    (await request(e2e.http).get('/api/users/me/tokens').set(auth).expect(200))
      .body as Token[];

  beforeAll(async () => {
    e2e = await createE2eApp();
  });
  afterAll(async () => {
    await e2e.app.close();
  });
  beforeEach(async () => {
    await resetDatabase(e2e.prisma);
    ann = bearer((await signIn(e2e.http, 'ann')).accessToken);
    bob = bearer((await signIn(e2e.http, 'bob')).accessToken);
  });

  it('creates a token, shows it once, then lists it without the token', async () => {
    const created = await create(ann, {
      name: '  Claude Code  ',
      scope: 'WRITE',
    });
    expect(created.token).toMatch(/^blp_/);
    expect(created).toMatchObject({
      name: 'Claude Code',
      scope: 'WRITE',
      prefix: created.token!.slice(0, 8),
      lastUsedAt: null,
    });

    const rows = await list(ann);
    expect(rows).toHaveLength(1);
    expect(rows[0]).not.toHaveProperty('token');
    expect(rows[0]).not.toHaveProperty('tokenHash');
    expect(rows[0].id).toBe(created.id);
    expect(await list(bob)).toEqual([]);
  });

  it('expires a token after the chosen number of days', async () => {
    const forever = await create(ann, { name: 'forever', scope: 'READ' });
    expect(forever.expiresAt).toBeNull();
    const month = await create(ann, {
      name: 'month',
      scope: 'READ',
      expiresInDays: 30,
    });
    const days =
      (new Date(month.expiresAt!).getTime() - Date.now()) / (24 * 60 * 60_000);
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);
    expect((await list(ann)).map((t) => t.expiresAt)).toEqual([
      month.expiresAt,
      null,
    ]);

    const tokens = e2e.app.get(ApiTokensService);
    await expect(tokens.authenticate(month.token!)).resolves.not.toBeNull();
    await e2e.prisma.apiTokens.update({
      where: { id: month.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await expect(tokens.check(month.token!)).resolves.toEqual({
      problem: 'expired',
    });
    // Still listed, so it can be seen and revoked.
    expect(await list(ann)).toHaveLength(2);

    await create(ann, { name: 'x', scope: 'READ', expiresInDays: 45 }, 400);
    await create(ann, { name: 'x', scope: 'READ', expiresInDays: null });
  });

  it('validates the name and scope', async () => {
    await create(ann, { name: '', scope: 'READ' }, 400);
    await create(ann, { name: 'x'.repeat(61), scope: 'READ' }, 400);
    await create(ann, { name: 'ok', scope: 'ADMIN' }, 400);
    await create(ann, { name: 'ok' }, 400);
  });

  it('needs a web session: no session, and an agent token, are refused', async () => {
    await request(e2e.http).get('/api/users/me/tokens').expect(401);
    const { token } = await create(ann, { name: 'agent', scope: 'WRITE' });
    await request(e2e.http)
      .get('/api/users/me/tokens')
      .set(bearer(token!))
      .expect(401);
    await request(e2e.http)
      .post('/api/users/me/tokens')
      .set(bearer(token!))
      .send({ name: 'x', scope: 'WRITE' })
      .expect(401);
  });

  it("agent tokens don't work on the regular API", async () => {
    const { token } = await create(ann, { name: 'agent', scope: 'WRITE' });
    await request(e2e.http)
      .get('/api/application')
      .set(bearer(token!))
      .expect(401);
  });

  it('revokes only your own tokens', async () => {
    const { id, token } = await create(ann, { name: 'agent', scope: 'READ' });
    await request(e2e.http)
      .delete(`/api/users/me/tokens/${id}`)
      .set(bob)
      .expect(404);
    expect(await list(ann)).toHaveLength(1);

    const tokens = e2e.app.get(ApiTokensService);
    await expect(tokens.authenticate(token!)).resolves.toMatchObject({
      scope: 'READ',
    });
    await request(e2e.http)
      .delete(`/api/users/me/tokens/${id}`)
      .set(ann)
      .expect(200);
    expect(await list(ann)).toEqual([]);
    await expect(tokens.authenticate(token!)).resolves.toBeNull();
  });

  it('records when a token was used', async () => {
    const { token } = await create(ann, { name: 'agent', scope: 'READ' });
    const owner = await e2e.app.get(ApiTokensService).authenticate(token!);
    const [row] = await list(ann);
    expect(owner?.userId).toBeTruthy();
    expect(row.lastUsedAt).not.toBeNull();
  });

  it('allows at most 10 tokens', async () => {
    for (let i = 0; i < 10; i++)
      await create(ann, { name: `t${i}`, scope: 'READ' });
    await create(ann, { name: 'one too many', scope: 'READ' }, 400);
    await create(bob, { name: 'bob is fine', scope: 'READ' });
  });

  it("parallel requests can't pass the limit", async () => {
    for (let i = 0; i < 8; i++)
      await create(ann, { name: `t${i}`, scope: 'READ' });
    // A slow count makes the race certain if the count ever runs outside the
    // locked transaction again (the transaction's own client isn't slowed).
    const tokens = e2e.prisma.apiTokens;
    // eslint-disable-next-line @typescript-eslint/unbound-method -- put back as is below
    const original = tokens.count;
    const count = original.bind(tokens) as (args: object) => Promise<number>;
    tokens.count = ((args: object) =>
      new Promise((resolve) => setTimeout(resolve, 100)).then(() =>
        count(args),
      )) as unknown as typeof original;
    let statuses: number[];
    try {
      statuses = await Promise.all(
        Array.from({ length: 6 }, (_, i) =>
          request(e2e.http)
            .post('/api/users/me/tokens')
            .set(ann)
            .send({ name: `parallel ${i}`, scope: 'READ' })
            .then((res) => res.status),
        ),
      );
    } finally {
      tokens.count = original;
    }
    expect(statuses.filter((s) => s === 201)).toHaveLength(2);
    expect(statuses.filter((s) => s === 400)).toHaveLength(4);
    expect(await list(ann)).toHaveLength(10);
  });

  it('deleting the account deletes its tokens', async () => {
    const { token } = await create(ann, { name: 'agent', scope: 'WRITE' });
    await request(e2e.http).delete('/api/users/me').set(ann).expect(200);
    expect(await e2e.prisma.apiTokens.count()).toBe(0);
    await expect(
      e2e.app.get(ApiTokensService).authenticate(token!),
    ).resolves.toBeNull();
  });
});
