import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  bearer,
  createE2eApp,
  resetDatabase,
  signIn,
  type E2eApp,
} from './helpers';

type JobSearch = {
  id: string;
  name: string;
  startedAt: string;
  endedAt: string | null;
  outcome: string | null;
  applicationCount: number;
};
type Application = { id: string; name: string; jobSearchId: string | null };
type ListRow = { application: Application };

describe('Job searches API (e2e)', () => {
  let e2e: E2eApp;
  let ann: Record<string, string>;
  let bob: Record<string, string>;

  const searches = async (auth: Record<string, string>) =>
    (await request(e2e.http).get('/api/job-search').set(auth).expect(200))
      .body as JobSearch[];

  const createApp = async (
    auth: Record<string, string>,
    body: Record<string, unknown>,
  ) =>
    (
      await request(e2e.http)
        .post('/api/application')
        .set(auth)
        .send(body)
        .expect(201)
    ).body as Application;

  const listNames = async (auth: Record<string, string>, query = '') => {
    const res = await request(e2e.http)
      .get(`/api/application${query}`)
      .set(auth)
      .expect(200);
    return (res.body as { data: ListRow[] }).data
      .map((row) => row.application.name)
      .sort();
  };

  const startSearch = async (
    auth: Record<string, string>,
    body: Record<string, unknown> = {},
  ) =>
    (
      await request(e2e.http)
        .post('/api/job-search')
        .set(auth)
        .send(body)
        .expect(201)
    ).body as JobSearch;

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
    await request(e2e.http).get('/api/job-search').expect(401);
    await request(e2e.http).post('/api/job-search').send({}).expect(401);
  });

  it('gives a new user one current search, and puts new applications in it', async () => {
    const [current] = await searches(ann);
    expect(current).toMatchObject({ endedAt: null, applicationCount: 0 });

    const app = await createApp(ann, { name: 'IKEA', url: '' });
    expect(app.jobSearchId).toBe(current.id);
    expect(await searches(ann)).toEqual([
      expect.objectContaining({ id: current.id, applicationCount: 1 }),
    ]);
  });

  it('starting a new search ends the old one and hides its applications', async () => {
    const [first] = await searches(ann);
    await createApp(ann, { name: 'IKEA', url: '' });

    const second = await startSearch(ann, {
      name: 'Spring',
      outcome: 'PAUSED',
    });
    expect(second).toMatchObject({
      name: 'Spring',
      endedAt: null,
      applicationCount: 0,
    });
    await createApp(ann, { name: 'ASML', url: '' });

    const [newest, oldest] = await searches(ann);
    expect(newest).toMatchObject({ id: second.id, applicationCount: 1 });
    expect(oldest).toMatchObject({ id: first.id, outcome: 'PAUSED' });
    expect(oldest.endedAt).not.toBeNull();

    // Default list: the current search only (older extension builds too).
    expect(await listNames(ann)).toEqual(['ASML']);
    expect(await listNames(ann, '?jobSearch=all')).toEqual(['ASML', 'IKEA']);
    expect(await listNames(ann, `?jobSearch=${first.id}`)).toEqual(['IKEA']);
  });

  it('moves an application back to the current search', async () => {
    const old = await createApp(ann, { name: 'IKEA', url: '' });
    const current = await startSearch(ann);

    const moved = await request(e2e.http)
      .patch(`/api/application/${old.id}`)
      .set(ann)
      .send({ jobSearchId: current.id })
      .expect(200);
    expect((moved.body as Application).jobSearchId).toBe(current.id);
    expect(await listNames(ann)).toEqual(['IKEA']);
  });

  it("keeps searches private: no one else's search for create, move, list or rename", async () => {
    const [annsSearch] = await searches(ann);
    const bobsApp = await createApp(bob, { name: 'Philips', url: '' });

    await request(e2e.http)
      .post('/api/application')
      .set(bob)
      .send({ name: 'X', url: '', jobSearchId: annsSearch.id })
      .expect(404);
    await request(e2e.http)
      .patch(`/api/application/${bobsApp.id}`)
      .set(bob)
      .send({ jobSearchId: annsSearch.id })
      .expect(404);
    await request(e2e.http)
      .get(`/api/application?jobSearch=${annsSearch.id}`)
      .set(bob)
      .expect(404);
    await request(e2e.http)
      .patch(`/api/job-search/${annsSearch.id}`)
      .set(bob)
      .send({ name: 'Mine now' })
      .expect(404);
  });

  it('renames a search and validates input', async () => {
    const [current] = await searches(ann);
    const renamed = await request(e2e.http)
      .patch(`/api/job-search/${current.id}`)
      .set(ann)
      .send({ name: '  Front-end roles  ' })
      .expect(200);
    expect((renamed.body as JobSearch).name).toBe('Front-end roles');

    await request(e2e.http)
      .post('/api/job-search')
      .set(ann)
      .send({ outcome: 'HIRED' })
      .expect(400);
    await request(e2e.http)
      .get('/api/application?jobSearch=latest')
      .set(ann)
      .expect(400);
  });

  it('applications without a search end with the current search', async () => {
    const [first] = await searches(ann);
    // Saved by an older API version during a deploy: no search yet.
    const old = await createApp(ann, { name: 'IKEA', url: '' });
    await e2e.prisma.applications.update({
      where: { id: old.id },
      data: { jobSearchId: null },
    });
    expect(await listNames(ann)).toEqual(['IKEA']);

    await startSearch(ann);
    await startSearch(ann);

    expect(await listNames(ann)).toEqual([]);
    expect(await listNames(ann, `?jobSearch=${first.id}`)).toEqual(['IKEA']);
  });

  it('a text search stays within the job search and the archive filter', async () => {
    await createApp(ann, { name: 'Old Co', url: '' });
    await startSearch(ann);
    await createApp(ann, { name: 'New Co', url: '' });
    await createApp(ann, { name: 'Archived Co', url: '', archived: true });

    expect(await listNames(ann, '?search=co')).toEqual(['New Co']);
    expect(await listNames(ann, '?search=co&archived=true')).toEqual([
      'Archived Co',
    ]);
    expect(await listNames(ann, '?search=co&jobSearch=all')).toEqual([
      'New Co',
      'Old Co',
    ]);
  });

  it('400s (not 500) for null instead of a value', async () => {
    const [current] = await searches(ann);
    const app = await createApp(ann, { name: 'IKEA', url: '' });

    await request(e2e.http)
      .post('/api/application')
      .set(ann)
      .send({ name: 'X', url: '', jobSearchId: null })
      .expect(400);
    await request(e2e.http)
      .patch(`/api/application/${app.id}`)
      .set(ann)
      .send({ jobSearchId: null })
      .expect(400);
    const badName = await request(e2e.http)
      .patch(`/api/job-search/${current.id}`)
      .set(ann)
      .send({ name: null })
      .expect(400);
    expect((badName.body as { message: string[] }).message[0]).toBe(
      'name must be a string',
    );
    await request(e2e.http)
      .post('/api/job-search')
      .set(ann)
      .send({ outcome: null })
      .expect(400);
  });

  it('only an ended search can get an outcome', async () => {
    const [first] = await searches(ann);
    await request(e2e.http)
      .patch(`/api/job-search/${first.id}`)
      .set(ann)
      .send({ outcome: 'OFFER' })
      .expect(400);

    await startSearch(ann);
    const ended = await request(e2e.http)
      .patch(`/api/job-search/${first.id}`)
      .set(ann)
      .send({ outcome: 'OFFER' })
      .expect(200);
    expect((ended.body as JobSearch).outcome).toBe('OFFER');
  });

  it('deleting the account removes its searches', async () => {
    await createApp(ann, { name: 'IKEA', url: '' });
    await startSearch(ann);
    await searches(bob); // bob gets his current search
    expect(await e2e.prisma.jobSearches.count()).toBe(3);

    await request(e2e.http).delete('/api/users/me').set(ann).expect(200);
    expect(await e2e.prisma.jobSearches.count()).toBe(1); // bob's only
  });
});
