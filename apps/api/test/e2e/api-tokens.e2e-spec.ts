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

  it('deleting the account deletes its tokens', async () => {
    const { token } = await create(ann, { name: 'agent', scope: 'WRITE' });
    await request(e2e.http).delete('/api/users/me').set(ann).expect(200);
    expect(await e2e.prisma.apiTokens.count()).toBe(0);
    await expect(
      e2e.app.get(ApiTokensService).authenticate(token!),
    ).resolves.toBeNull();
  });
});
