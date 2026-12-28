import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {
  bearer,
  createE2eApp,
  resetDatabase,
  signIn,
  type E2eApp,
} from './helpers';

type AppOut = {
  id: string;
  company: string;
  position: string | null;
  status: string;
  applied_on: string;
  summary: string | null;
  notes: string | null;
  archived: boolean;
  interviews: { name: string | null; scheduled_at: string }[];
};
type Added = {
  added?: boolean;
  already_tracked?: boolean;
  application: AppOut;
};
type List = { total: number; applications: AppOut[] };
type Summary = {
  active_applications: number;
  by_status: Record<string, number>;
  no_reply_for_a_week_or_more: AppOut[];
  upcoming_interviews: { company: string; interview: string | null }[];
};
type ToolResult = {
  isError?: boolean;
  content: { type: string; text: string }[];
};

describe('MCP endpoint (e2e)', () => {
  let e2e: E2eApp;
  let url: URL;
  let ann: Record<string, string>;
  let bob: Record<string, string>;
  const clients: Client[] = [];

  const createToken = async (
    auth: Record<string, string>,
    scope: 'READ' | 'WRITE',
  ) =>
    (
      await request(e2e.http)
        .post('/api/users/me/tokens')
        .set(auth)
        .send({ name: 'test agent', scope })
        .expect(201)
    ).body as { id: string; token: string };

  const connect = async (token: string) => {
    const client = new Client({ name: 'e2e', version: '1.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(url, {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      }),
    );
    clients.push(client);
    return client;
  };

  const call = async <T = AppOut>(
    client: Client,
    name: string,
    args: Record<string, unknown> = {},
  ) => {
    const result = (await client.callTool({
      name,
      arguments: args,
    })) as ToolResult;
    const text = result.content[0]?.text ?? '';
    const isError = !!result.isError;
    return { isError, text, data: (isError ? null : JSON.parse(text)) as T };
  };

  beforeAll(async () => {
    e2e = await createE2eApp();
    await e2e.app.listen(0, '127.0.0.1');
    const server = e2e.app.getHttpServer() as unknown as Server;
    const { port } = server.address() as AddressInfo;
    url = new URL(`http://127.0.0.1:${port}/api/mcp`);
  });
  afterAll(async () => {
    await Promise.all(clients.map((c) => c.close().catch(() => undefined)));
    await e2e.app.close();
  });
  beforeEach(async () => {
    await resetDatabase(e2e.prisma);
    ann = bearer((await signIn(e2e.http, 'ann')).accessToken);
    bob = bearer((await signIn(e2e.http, 'bob')).accessToken);
  });

  describe('authentication', () => {
    it('needs a token, and says so with WWW-Authenticate', async () => {
      const res = await request(e2e.http).post('/api/mcp').send({}).expect(401);
      expect(res.headers['www-authenticate']).toMatch(/^Bearer/);
    });

    it("doesn't accept a web session (JWT) or a revoked token", async () => {
      await request(e2e.http).post('/api/mcp').set(ann).send({}).expect(401);
      const { id, token } = await createToken(ann, 'WRITE');
      await connect(token);
      await request(e2e.http)
        .delete(`/api/users/me/tokens/${id}`)
        .set(ann)
        .expect(200);
      await request(e2e.http)
        .post('/api/mcp')
        .set(bearer(token))
        .send({})
        .expect(401);
    });

    it('refuses an expired token, and says it expired', async () => {
      const { id, token } = await createToken(ann, 'READ');
      await e2e.prisma.apiTokens.update({
        where: { id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      const res = await request(e2e.http)
        .post('/api/mcp')
        .set(bearer(token))
        .send({})
        .expect(401);
      expect((res.body as { message: string }).message).toMatch(/expired/);
    });

    it('answers GET and DELETE with 405 (stateless: no streams or sessions)', async () => {
      const { token } = await createToken(ann, 'READ');
      await request(e2e.http).get('/api/mcp').set(bearer(token)).expect(405);
      await request(e2e.http).delete('/api/mcp').set(bearer(token)).expect(405);
    });
  });

  it('gives READ tokens only the read tools, WRITE tokens all of them', async () => {
    const reader = await connect((await createToken(ann, 'READ')).token);
    const writer = await connect((await createToken(ann, 'WRITE')).token);
    const names = async (c: Client) =>
      (await c.listTools()).tools.map((t) => t.name).sort();
    expect(await names(reader)).toEqual([
      'get_application',
      'list_applications',
      'list_job_searches',
      'search_summary',
    ]);
    expect(await names(writer)).toEqual([
      'add_application',
      'add_application_from_link',
      'add_interview',
      'get_application',
      'list_applications',
      'list_job_searches',
      'search_summary',
      'update_application',
    ]);
    const tools = (await writer.listTools()).tools;
    expect(
      tools.find((t) => t.name === 'list_applications')?.annotations
        ?.readOnlyHint,
    ).toBe(true);
    expect(
      tools.find((t) => t.name === 'add_application')?.annotations,
    ).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(tools.some((t) => /delete/i.test(t.name))).toBe(false);
  });

  it('adds, lists, updates and summarises applications for the token owner only', async () => {
    const agent = await connect((await createToken(ann, 'WRITE')).token);

    const added = await call<Added>(agent, 'add_application', {
      company: '  Northwind Labs ',
      position: 'Front-end Engineer',
      url: 'https://jobs.northwind.example/1',
      applied_on: '2026-11-01',
      summary: 'Builds dashboards.',
    });
    expect(added.isError).toBe(false);
    expect(added.data.application).toMatchObject({
      company: 'Northwind Labs',
      position: 'Front-end Engineer',
      status: 'applied',
      applied_on: '2026-11-01',
      summary: 'Builds dashboards.',
    });
    const id = added.data.application.id;

    // Same link again: no duplicate.
    const again = await call<Added>(agent, 'add_application', {
      company: 'Northwind',
      url: 'https://jobs.northwind.example/1',
    });
    expect(again.data).toMatchObject({
      already_tracked: true,
      application: { id },
    });

    await call<Added>(agent, 'add_application', {
      company: 'Orbit Analytics',
      status: 'interview',
    });

    // Visible in the web app's API, and only for ann.
    const rest = await request(e2e.http)
      .get('/api/application')
      .set(ann)
      .expect(200);
    expect((rest.body as { data: unknown[] }).data).toHaveLength(2);
    const bobs = await request(e2e.http)
      .get('/api/application')
      .set(bob)
      .expect(200);
    expect((bobs.body as { data: unknown[] }).data).toHaveLength(0);

    const interviews = await call<List>(agent, 'list_applications', {
      status: 'interview',
    });
    expect(
      interviews.data.applications.map((a: { company: string }) => a.company),
    ).toEqual(['Orbit Analytics']);

    const updated = await call(agent, 'update_application', {
      id,
      status: 'interview',
      append_note: 'Recruiter replied.',
    });
    expect(updated.data).toMatchObject({
      status: 'interview',
      notes: 'Recruiter replied.',
    });
    const appended = await call(agent, 'update_application', {
      id,
      append_note: 'Second round next week.',
    });
    expect(appended.data.notes).toBe(
      'Recruiter replied.\nSecond round next week.',
    );

    const withInterview = await call(agent, 'add_interview', {
      application_id: id,
      scheduled_at: '2099-01-10T14:00:00+01:00',
      name: 'Technical interview',
      location_link: 'https://meet.example/x',
    });
    expect(withInterview.data.interviews).toEqual([
      expect.objectContaining({
        name: 'Technical interview',
        scheduled_at: '2099-01-10T13:00:00.000Z',
      }),
    ]);

    const summary = await call<Summary>(agent, 'search_summary');
    expect(summary.data).toMatchObject({
      active_applications: 2,
      by_status: { applied: 0, interview: 2, offer: 0, rejected: 0 },
    });
    expect(summary.data.upcoming_interviews[0]).toMatchObject({
      company: 'Northwind Labs',
      interview: 'Technical interview',
    });

    const archived = await call(agent, 'update_application', {
      id,
      archived: true,
    });
    expect(archived.data.archived).toBe(true);
    expect((await call<List>(agent, 'list_applications')).data.total).toBe(1);
    expect(
      (await call<List>(agent, 'list_applications', { archived: true })).data
        .total,
    ).toBe(1);

    const searches = await call<unknown[]>(agent, 'list_job_searches');
    expect(searches.data).toEqual([
      expect.objectContaining({ ended_at: null, application_count: 2 }),
    ]);
  });

  it('lists applications with no reply for a week', async () => {
    const agent = await connect((await createToken(ann, 'WRITE')).token);
    await call<Added>(agent, 'add_application', {
      company: 'Old One',
      applied_on: '2026-01-05',
    });
    await call<Added>(agent, 'add_application', { company: 'New One' });
    const summary = await call<Summary>(agent, 'search_summary');
    expect(
      summary.data.no_reply_for_a_week_or_more.map(
        (a: { company: string }) => a.company,
      ),
    ).toEqual(['Old One']);
  });

  it("can't read or change another user's application", async () => {
    const bobAgent = await connect((await createToken(bob, 'WRITE')).token);
    const { data } = await call<Added>(bobAgent, 'add_application', {
      company: 'Bob Co',
    });
    const annAgent = await connect((await createToken(ann, 'WRITE')).token);
    const read = await call(annAgent, 'get_application', {
      id: data.application.id,
    });
    expect(read.isError).toBe(true);
    expect(read.text).toMatch(/not found/i);
    const change = await call(annAgent, 'update_application', {
      id: data.application.id,
      status: 'offer',
    });
    expect(change.isError).toBe(true);
    const interview = await call(annAgent, 'add_interview', {
      application_id: data.application.id,
      scheduled_at: '2099-01-01T10:00:00Z',
    });
    expect(interview.isError).toBe(true);
  });

  it('uses the same validation as the app, with readable errors', async () => {
    const agent = await connect((await createToken(ann, 'WRITE')).token);
    const bad = await call<Added>(agent, 'add_application', {
      company: 'Evil <script>',
    });
    expect(bad).toMatchObject({ isError: true });
    expect(bad.text).toMatch(/invalid characters/i);
    const long = await call<Added>(agent, 'add_application', {
      company: 'X',
      notes: 'n'.repeat(501),
    });
    expect(long.isError).toBe(true);
    const nothing = await call(agent, 'update_application', {
      id: '123e4567-e89b-12d3-a456-426614174000',
    });
    expect(nothing.text).toMatch(/nothing to change/i);
  });

  it('accepts only real dates, and date-times with a time zone', async () => {
    const agent = await connect((await createToken(ann, 'WRITE')).token);
    for (const applied_on of ['Dec 1', '2026-02-30', '12/01/2026']) {
      const bad = await call(agent, 'add_application', {
        company: 'Acme',
        applied_on,
      });
      expect(bad.isError, applied_on).toBe(true);
      expect(bad.text).toMatch(/2026-12-01/);
    }
    const day = await call<Added>(agent, 'add_application', {
      company: 'Acme',
      applied_on: '2024-02-29',
    });
    expect(day.data.application.applied_on).toBe('2024-02-29');

    const id = day.data.application.id;
    for (const scheduled_at of [
      '2026-12-24T14:00',
      '12/24/2026 14:00',
      '2026-12-24T25:00:00Z',
    ]) {
      const bad = await call(agent, 'add_interview', {
        application_id: id,
        scheduled_at,
      });
      expect(bad.isError, scheduled_at).toBe(true);
      expect(bad.text).toMatch(/time zone/);
    }
    const ok = await call(agent, 'add_interview', {
      application_id: id,
      scheduled_at: '2026-12-24T14:00:00+01:00',
    });
    expect(ok.data.interviews[0].scheduled_at).toBe('2026-12-24T13:00:00.000Z');
  });

  it('keeps every note when several are added at once', async () => {
    const agent = await connect((await createToken(ann, 'WRITE')).token);
    const { id } = (
      await call<Added>(agent, 'add_application', {
        company: 'Acme',
        notes: 'First.',
      })
    ).data.application;
    const results = await Promise.all(
      ['A', 'B', 'C', 'D', 'E'].map((line) =>
        call(agent, 'update_application', { id, append_note: line }),
      ),
    );
    expect(results.every((r) => !r.isError)).toBe(true);
    const app = await call(agent, 'get_application', { id });
    expect(app.data.notes!.split('\n').sort()).toEqual([
      'A',
      'B',
      'C',
      'D',
      'E',
      'First.',
    ]);

    const tooLong = await call(agent, 'update_application', {
      id,
      append_note: 'x'.repeat(500),
    });
    expect(tooLong.isError).toBe(true);
    expect(tooLong.text).toMatch(/up to 500 characters/);
  });

  it('explains when reading a link with AI is not available', async () => {
    const agent = await connect((await createToken(ann, 'WRITE')).token);
    const result = await call(agent, 'add_application_from_link', {
      url: 'https://jobs.example/1',
    });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/use add_application/i);
  });

  it('read-only tokens cannot call write tools', async () => {
    const reader = await connect((await createToken(ann, 'READ')).token);
    const result = (await reader.callTool({
      name: 'add_application',
      arguments: { company: 'X' },
    })) as ToolResult;
    expect(result.isError).toBe(true);
    expect(await e2e.prisma.applications.count()).toBe(0);
  });
});
