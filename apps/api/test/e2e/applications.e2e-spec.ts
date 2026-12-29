import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  bearer,
  createE2eApp,
  resetDatabase,
  signIn,
  type E2eApp,
} from './helpers';

type Application = {
  id: string;
  name: string;
  position: string;
  archived: boolean;
  interviewCount: number;
  interviews?: Array<{ id: string; name: string | null }>;
};
type Page<T> = {
  data: T[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
};
type ListRow = {
  applicationId: string;
  application: Application & { reachedStatus?: string };
};

describe('Applications API (e2e)', () => {
  let e2e: E2eApp;
  let ann: Record<string, string>;
  let bob: Record<string, string>;

  /** Creates an application as `auth` and returns it. */
  const create = async (
    auth: Record<string, string>,
    body: Record<string, unknown>,
  ) => {
    const res = await request(e2e.http)
      .post('/api/application')
      .set(auth)
      .send(body)
      .expect(201);
    return res.body as Application;
  };

  const list = async (auth: Record<string, string>, query = '') => {
    const res = await request(e2e.http)
      .get(`/api/application${query}`)
      .set(auth)
      .expect(200);
    return res.body as Page<ListRow>;
  };

  beforeAll(async () => {
    e2e = await createE2eApp();
  });
  beforeEach(async () => {
    await resetDatabase(e2e.prisma);
    ann = bearer((await signIn(e2e.http, 'ann')).accessToken);
    bob = bearer((await signIn(e2e.http, 'bob')).accessToken);
  });
  afterAll(() => e2e.app.close());

  it('requires sign-in', async () => {
    await request(e2e.http).get('/api/application').expect(401);
    await request(e2e.http)
      .post('/api/application')
      .send({ name: 'X' })
      .expect(401);
  });

  describe('CRUD', () => {
    it('creates, reads, updates and deletes an application with interviews', async () => {
      const created = await create(ann, {
        name: 'IKEA',
        position: 'Front-end Engineer',
        interviews: [
          { name: 'Screening', scheduledAt: '2026-12-10T10:00:00Z' },
        ],
      });
      expect(created).toMatchObject({
        name: 'IKEA',
        position: 'Front-end Engineer',
        archived: false,
        interviewCount: 1,
        interviews: [expect.objectContaining({ name: 'Screening' })],
      });

      await request(e2e.http)
        .get(`/api/application/${created.id}`)
        .set(ann)
        .expect(200)
        .expect((res) => expect((res.body as Application).name).toBe('IKEA'));

      const updated = await request(e2e.http)
        .patch(`/api/application/${created.id}`)
        .set(ann)
        .send({ archived: true, interviews: [] })
        .expect(200);
      expect(updated.body).toMatchObject({ archived: true, interviewCount: 0 });

      await request(e2e.http)
        .delete(`/api/application/${created.id}`)
        .set(ann)
        .expect(200);
      await request(e2e.http)
        .get(`/api/application/${created.id}`)
        .set(ann)
        .expect(404);
      // The interview went with it (no orphan rows).
      await expect(e2e.prisma.interviews.count()).resolves.toBe(0);
    });

    it('400s for a malformed id', async () => {
      await request(e2e.http)
        .get('/api/application/not-a-uuid')
        .set(ann)
        .expect(400);
    });
  });

  describe('ownership', () => {
    it("hides another user's application: no read, update or delete", async () => {
      const annsApp = await create(ann, { name: 'IKEA' });

      await request(e2e.http)
        .get(`/api/application/${annsApp.id}`)
        .set(bob)
        .expect(404);
      await request(e2e.http)
        .patch(`/api/application/${annsApp.id}`)
        .set(bob)
        .send({ name: 'Hacked' })
        .expect(404);
      await request(e2e.http)
        .delete(`/api/application/${annsApp.id}`)
        .set(bob)
        .expect(404);
      expect((await list(bob)).meta.total).toBe(0);

      // Ann's data is untouched.
      const mine = await list(ann);
      expect(mine.data.map((row) => row.application.name)).toEqual(['IKEA']);
    });

    it("rejects creating with another user's application id (409)", async () => {
      const annsApp = await create(ann, { name: 'IKEA' });
      await request(e2e.http)
        .post('/api/application')
        .set(bob)
        .send({ id: annsApp.id, name: 'Mine now' })
        .expect(409);
    });

    it("protects another user's interviews", async () => {
      const annsApp = await create(ann, {
        name: 'IKEA',
        interviews: [
          { name: 'Screening', scheduledAt: '2026-12-10T10:00:00Z' },
        ],
      });
      const interviewId = annsApp.interviews![0].id;

      await request(e2e.http)
        .get(`/api/interview/${interviewId}`)
        .set(bob)
        .expect(403);
      await request(e2e.http)
        .patch(`/api/interview/${interviewId}`)
        .set(bob)
        .send({ notes: 'x' })
        .expect(403);
      await request(e2e.http)
        .delete(`/api/interview/${interviewId}`)
        .set(bob)
        .expect(403);
      await request(e2e.http)
        .post(`/api/interview/application/${annsApp.id}`)
        .set(bob)
        .send({ name: 'Sneaky', scheduledAt: '2026-12-11T10:00:00Z' })
        .expect(404);
      const bobsInterviews = await request(e2e.http)
        .get('/api/interview')
        .set(bob)
        .expect(200);
      expect(bobsInterviews.body).toEqual([]);
    });
  });

  describe('listing', () => {
    it('paginates newest first, with numeric query params', async () => {
      for (const name of ['A', 'B', 'C']) {
        await create(ann, { name });
      }

      const page2 = await list(ann, '?page=2&limit=2');
      expect(page2.meta).toEqual({
        page: 2,
        limit: 2,
        total: 3,
        totalPages: 2,
        hasNext: false,
        hasPrev: true,
      });
      expect(page2.data.map((row) => row.application.name)).toEqual(['A']);

      const page1 = await list(ann, '?limit=2');
      expect(page1.data.map((row) => row.application.name)).toEqual(['C', 'B']);
    });

    it('searches by name, case-insensitively', async () => {
      await create(ann, { name: 'IKEA' });
      await create(ann, { name: 'Spotify' });
      const found = await list(ann, '?search=ikea');
      expect(found.data.map((row) => row.application.name)).toEqual(['IKEA']);
    });

    it('lists active and archived applications separately', async () => {
      const old = await create(ann, { name: 'Old' });
      await create(ann, { name: 'Current' });
      await request(e2e.http)
        .patch(`/api/application/${old.id}`)
        .set(ann)
        .send({ archived: true })
        .expect(200);

      const active = await list(ann);
      expect(active.data.map((row) => row.application.name)).toEqual([
        'Current',
      ]);
      const archived = await list(ann, '?archived=true');
      expect(archived.data.map((row) => row.application.name)).toEqual(['Old']);
    });

    // Searching used to drop the `archived` filter (see pagination.service.spec.ts).
    it('keeps archived applications out of an active-list search', async () => {
      const old = await create(ann, { name: 'IKEA (old)' });
      await create(ann, { name: 'IKEA' });
      await request(e2e.http)
        .patch(`/api/application/${old.id}`)
        .set(ann)
        .send({ archived: true })
        .expect(200);

      const found = await list(ann, '?search=ikea');
      expect(found.data.map((row) => row.application.name)).toEqual(['IKEA']);
    });

    it('includes interviews only when asked', async () => {
      await create(ann, {
        name: 'IKEA',
        interviews: [
          { name: 'Screening', scheduledAt: '2026-12-10T10:00:00Z' },
        ],
      });

      const plain = await list(ann);
      expect(plain.data[0].application.interviewCount).toBe(1);
      expect(plain.data[0].application).not.toHaveProperty('interviews');

      const withInterviews = await list(ann, '?include=interviews');
      expect(withInterviews.data[0].application.interviews).toEqual([
        expect.objectContaining({ name: 'Screening' }),
      ]);
    });
  });

  describe('validation (global ValidationPipe from configureApp)', () => {
    it.each([
      ['a missing name', {}],
      ['an empty name', { name: '' }],
      ['a too long name', { name: 'x'.repeat(201) }],
      ['an unknown status', { name: 'IKEA', status: 'HIRED_TWICE' }],
      ['a non-URL url', { name: 'IKEA', url: 'not a url' }],
    ])('400s for %s', async (_label, body) => {
      await request(e2e.http)
        .post('/api/application')
        .set(ann)
        .send(body)
        .expect(400);
      await expect(e2e.prisma.applications.count()).resolves.toBe(0);
    });

    it('400s for a page size over the maximum', async () => {
      await request(e2e.http)
        .get('/api/application?limit=101')
        .set(ann)
        .expect(400);
    });

    it('drops properties the DTO does not declare', async () => {
      const created = await create(ann, { name: 'IKEA', isAdmin: true });
      expect(created).not.toHaveProperty('isAdmin');
    });

    it('keeps a client-supplied createdAt (data created offline)', async () => {
      const created = await create(ann, {
        name: 'IKEA',
        createdAt: '2026-01-15T08:30:00.000Z',
      });
      const row = await e2e.prisma.applications.findUniqueOrThrow({
        where: { id: created.id },
      });
      expect(row.createdAt.toISOString()).toBe('2026-01-15T08:30:00.000Z');
    });
  });
  describe('status history', () => {
    const history = (applicationId: string) =>
      e2e.prisma.applicationStatusChanges.findMany({
        where: { applicationId },
        orderBy: { changedAt: 'asc' },
        select: { fromStatus: true, toStatus: true },
      });
    const patch = (id: string, body: Record<string, unknown>) =>
      request(e2e.http)
        .patch(`/api/application/${id}`)
        .set(ann)
        .send(body)
        .expect(200);

    it('records the start and every real status change, nothing else', async () => {
      const app = await create(ann, { name: 'IKEA', url: '' });
      await patch(app.id, { notes: 'Applied via the careers site' });
      await patch(app.id, { status: 'INTERVIEW' });
      await patch(app.id, { status: 'INTERVIEW', favorite: true });
      await patch(app.id, { status: 'OFFERED' });

      expect(await history(app.id)).toEqual([
        { fromStatus: null, toStatus: 'PENDING' },
        { fromStatus: 'PENDING', toStatus: 'INTERVIEW' },
        { fromStatus: 'INTERVIEW', toStatus: 'OFFERED' },
      ]);
    });

    it('dates the first row with a client-supplied createdAt (data created offline)', async () => {
      const app = await create(ann, {
        name: 'IKEA',
        url: '',
        status: 'INTERVIEW',
        createdAt: '2026-01-15T08:30:00.000Z',
      });
      const [first] = await e2e.prisma.applicationStatusChanges.findMany({
        where: { applicationId: app.id },
      });
      expect(first.changedAt.toISOString()).toBe('2026-01-15T08:30:00.000Z');
    });

    it('sees a status saved by a concurrent update (reads under a row lock)', async () => {
      const app = await create(ann, { name: 'IKEA', url: '' });
      let saving: Promise<unknown> = Promise.resolve();
      // Another writer holds the row while the PATCH starts, then saves INTERVIEW.
      await e2e.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM applications WHERE id = ${app.id} FOR UPDATE`;
        saving = patch(app.id, { status: 'OFFERED' }).then(() => undefined);
        await new Promise((resolve) => setTimeout(resolve, 300));
        await tx.applications.update({
          where: { id: app.id },
          data: { status: 'INTERVIEW' },
        });
      });
      await saving;

      // Without the lock the PATCH would have read PENDING before waiting.
      expect(await history(app.id)).toEqual([
        { fromStatus: null, toStatus: 'PENDING' },
        { fromStatus: 'INTERVIEW', toStatus: 'OFFERED' },
      ]);
    });

    it('is deleted together with the application', async () => {
      const app = await create(ann, {
        name: 'IKEA',
        url: '',
        status: 'REJECTED',
      });
      expect(await history(app.id)).toEqual([
        { fromStatus: null, toStatus: 'REJECTED' },
      ]);

      await request(e2e.http)
        .delete(`/api/application/${app.id}`)
        .set(ann)
        .expect(200);
      expect(await history(app.id)).toEqual([]);
    });

    it('reports the furthest stage reached, also after a rejection', async () => {
      // Interview, then rejected.
      const interviewed = await create(ann, { name: 'IKEA', url: '' });
      await patch(interviewed.id, { status: 'INTERVIEW' });
      const rejected = await patch(interviewed.id, { status: 'REJECTED' });
      expect(rejected.body).toMatchObject({
        status: 'REJECTED',
        reachedStatus: 'INTERVIEW',
      });
      // Imported as Rejected with an interview saved: no Interview in its history.
      await create(ann, {
        name: 'Spotify',
        status: 'REJECTED',
        interviews: [
          { name: 'Screening', scheduledAt: '2026-12-10T10:00:00Z' },
        ],
      });
      // Rejected straight away.
      await create(ann, { name: 'Klarna', status: 'REJECTED' });
      await create(ann, { name: 'Zalando' });

      const reached = Object.fromEntries(
        (await list(ann)).data.map((row) => [
          row.application.name,
          row.application.reachedStatus,
        ]),
      );
      expect(reached).toEqual({
        IKEA: 'INTERVIEW',
        Spotify: 'INTERVIEW',
        Klarna: 'PENDING',
        Zalando: 'PENDING',
      });
    });

    it('remembers Interview for data older than the history', async () => {
      const app = await create(ann, { name: 'Contoso', status: 'INTERVIEW' });
      // As if created before the history table existed.
      await e2e.prisma.applicationStatusChanges.deleteMany({
        where: { applicationId: app.id },
      });
      const rejected = await patch(app.id, { status: 'REJECTED' });
      expect(rejected.body).toMatchObject({
        status: 'REJECTED',
        reachedStatus: 'INTERVIEW',
      });
    });
  });
});
