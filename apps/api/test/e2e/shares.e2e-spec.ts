import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PUBLIC_SHARE_REQUESTS_PER_MINUTE } from 'src/share/public-rate-limit.guard';
import {
  bearer,
  createE2eApp,
  resetDatabase,
  signIn,
  type E2eApp,
} from './helpers';

type Share = {
  code: string;
  url: string;
  imageUrl: string;
  createdAt: string;
  text: string;
  theme: 'light' | 'dark';
  displayName: string | null;
  offerCompany: string | null;
  reused: boolean;
  upToDate: boolean;
};

/** Collects a binary response body (supertest only buffers known types). */
const binary = (
  res: request.Response,
  cb: (err: Error | null, body: Buffer) => void,
) => {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

const pngSize = (png: Buffer) => ({
  width: png.readUInt32BE(16),
  height: png.readUInt32BE(20),
});

const SECRETS = {
  name: 'Secret Corp',
  position: 'Staff Wizard',
  url: 'https://jobs.example/secret-posting',
  description: 'A very secret summary',
  notes: 'Recruiter jane@example.com',
};

describe('Sharing a job search (e2e)', () => {
  let e2e: E2eApp;
  let ann: Record<string, string>;
  let bob: Record<string, string>;
  let searchId: string;
  // Each test is its own visitor, so the rate limit test doesn't spill over.
  let visitor = 0;
  const publicGet = (path: string) =>
    request(e2e.http)
      .get(path)
      .set('X-Forwarded-For', `203.0.113.${++visitor % 250}`);

  const addApplication = (body: object) =>
    request(e2e.http).post('/api/application').set(ann).send(body).expect(201);
  const share = async (
    auth: Record<string, string>,
    id: string,
    body = {},
    status = 201,
  ) =>
    (
      await request(e2e.http)
        .post(`/api/job-search/${id}/share`)
        .set(auth)
        .send(body)
        .expect(status)
    ).body as Share;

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
    await addApplication({ ...SECRETS, status: 'INTERVIEW' });
    await addApplication({
      name: 'Northwind',
      url: 'https://northwind.example/job',
      status: 'OFFERED',
    });
    const searches = (
      await request(e2e.http).get('/api/job-search').set(ann).expect(200)
    ).body as { id: string }[];
    searchId = searches[0].id;
  });

  it('shares a link whose page and picture are public, without names', async () => {
    const created = await share(ann, searchId, {
      theme: 'dark',
      displayName: ' Ann ',
    });
    expect(created.code).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(created).toMatchObject({
      url: `https://blipfer.test/r/${created.code}`,
      imageUrl: `https://blipfer.test/r/${created.code}/image.png`,
      theme: 'dark',
      displayName: 'Ann',
      offerCompany: null,
      reused: false,
    });
    expect(created.text).toContain('2 applications');

    const page = await publicGet(`/r/${created.code}`).expect(200);
    expect(page.headers['content-type']).toContain('text/html');
    expect(page.headers['cache-control']).toBe('no-store');
    expect(page.headers['x-robots-tag']).toContain('noindex');
    expect(page.headers['content-security-policy']).toContain(
      "default-src 'none'",
    );
    expect(page.text).toContain(
      `<meta property="og:image" content="https://blipfer.test/r/${created.code}/image.png">`,
    );
    expect(page.text).toContain(
      '<meta name="twitter:card" content="summary_large_image">',
    );
    expect(page.text).toContain(
      '<meta name="robots" content="noindex, nofollow">',
    );
    expect(page.text).toContain('Ann&#39;s job search');
    for (const secret of [...Object.values(SECRETS), 'Northwind', searchId]) {
      expect(page.text).not.toContain(secret);
    }
    const row = await e2e.prisma.jobSearchShares.findFirstOrThrow();
    for (const secret of [...Object.values(SECRETS), 'Northwind', searchId]) {
      expect(JSON.stringify(row.snapshot)).not.toContain(secret);
    }

    const image = await publicGet(`/r/${created.code}/image.png`)
      .buffer(true)
      .parse(binary)
      .expect(200);
    expect(image.headers['content-type']).toBe('image/png');
    expect(image.headers['cache-control']).toBe('private, max-age=300');
    expect(pngSize(image.body as Buffer)).toEqual({ width: 1200, height: 630 });
  });

  it('names the offer company only when asked', async () => {
    const plain = await share(ann, searchId);
    expect(plain.offerCompany).toBeNull();
    const named = await share(ann, searchId, { showOfferCompany: true });
    expect(named.offerCompany).toBe('Northwind');
    expect(named.code).not.toBe(plain.code);
    const page = await publicGet(`/r/${named.code}`).expect(200);
    expect(page.text).toContain('Offer from Northwind');
    expect(page.text).not.toContain('Secret Corp');
  });

  it('reuses the link while nothing changed, and makes a new one after a change', async () => {
    const first = await share(ann, searchId, {
      theme: 'dark',
      displayName: 'Ann',
    });
    const again = await share(ann, searchId, {
      theme: 'dark',
      displayName: 'Ann',
    });
    expect(again).toMatchObject({ code: first.code, reused: true });
    const currentOf = async () =>
      (
        (
          await request(e2e.http)
            .get(`/api/job-search/${searchId}/share`)
            .set(ann)
            .expect(200)
        ).body as { share: Share }
      ).share;
    expect(await currentOf()).toMatchObject({
      code: first.code,
      upToDate: true,
    });

    await addApplication({ name: 'Another', url: 'https://another.example' });
    expect(await currentOf()).toMatchObject({
      code: first.code,
      upToDate: false,
    });
    const fresh = await share(ann, searchId, {
      theme: 'dark',
      displayName: 'Ann',
    });
    expect(fresh.reused).toBe(false);
    expect(fresh.code).not.toBe(first.code);
    // The older link still works: it may be in a post.
    await publicGet(`/r/${first.code}`).expect(200);

    expect(await currentOf()).toMatchObject({
      code: fresh.code,
      upToDate: true,
    });
  });

  it('makes one link when Share is clicked twice at once', async () => {
    const [first, second] = await Promise.all([
      share(ann, searchId, { theme: 'light' }),
      share(ann, searchId, { theme: 'light' }),
    ]);
    expect(second.code).toBe(first.code);
    expect(
      await e2e.prisma.jobSearchShares.count({
        where: { jobSearchId: searchId },
      }),
    ).toBe(1);
  });

  it('stops every link of the search', async () => {
    const first = await share(ann, searchId);
    await addApplication({ name: 'Another', url: 'https://another.example' });
    const second = await share(ann, searchId);

    await request(e2e.http)
      .delete(`/api/job-search/${searchId}/share`)
      .set(ann)
      .expect(204);
    for (const code of [first.code, second.code]) {
      const page = await publicGet(`/r/${code}`).expect(404);
      expect(page.headers['x-robots-tag']).toContain('noindex');
      expect(page.text).toContain("isn't shared anymore");
      await publicGet(`/r/${code}/image.png`).expect(404);
    }
    const current = await request(e2e.http)
      .get(`/api/job-search/${searchId}/share`)
      .set(ann)
      .expect(200);
    expect(current.body).toEqual({ share: null });
    // Sharing again makes a new link.
    const third = await share(ann, searchId);
    expect([first.code, second.code]).not.toContain(third.code);
  });

  it("keeps other users out of a search's sharing", async () => {
    await share(bob, searchId, {}, 404);
    await request(e2e.http)
      .get(`/api/job-search/${searchId}/share`)
      .set(bob)
      .expect(404);
    await request(e2e.http)
      .delete(`/api/job-search/${searchId}/share`)
      .set(bob)
      .expect(404);
    await request(e2e.http)
      .get(`/api/job-search/${searchId}/share/image`)
      .set(bob)
      .expect(404);
    await request(e2e.http)
      .post(`/api/job-search/${searchId}/share`)
      .send({})
      .expect(401);
    await request(e2e.http)
      .get(`/api/job-search/${searchId}/share/image`)
      .expect(401);
  });

  it('validates the options', async () => {
    await share(ann, searchId, { theme: 'neon' }, 400);
    await share(ann, searchId, { displayName: 'x'.repeat(41) }, 400);
    await request(e2e.http)
      .get(`/api/job-search/${searchId}/share/image?format=poster`)
      .set(ann)
      .expect(400);
  });

  it('renders downloads from live data in every format, sharing nothing', async () => {
    for (const [format, size] of [
      ['square', { width: 1080, height: 1080 }],
      ['portrait', { width: 1080, height: 1350 }],
      ['landscape', { width: 1920, height: 1080 }],
      ['link', { width: 1200, height: 630 }],
    ] as const) {
      const res = await request(e2e.http)
        .get(
          `/api/job-search/${searchId}/share/image?format=${format}&theme=dark&showOfferCompany=true`,
        )
        .set(ann)
        .buffer(true)
        .parse(binary)
        .expect(200);
      expect(res.headers['content-type']).toBe('image/png');
      expect(res.headers['cache-control']).toBe('private, no-store');
      expect(pngSize(res.body as Buffer)).toEqual(size);
    }
    expect(await e2e.prisma.jobSearchShares.count()).toBe(0);
  });

  it('serves the public pages outside /api only, and 404s unknown codes', async () => {
    const { code } = await share(ann, searchId);
    await publicGet(`/api/r/${code}`).expect(404);
    await publicGet('/r/AAAAAAAAAAAAAAAAAAAAAA').expect(404);
    await publicGet('/r/not-a-code').expect(404);
    await publicGet('/r/AAAAAAAAAAAAAAAAAAAAAA/image.png').expect(404);
    // Everything else stays under /api.
    await request(e2e.http).get('/job-search').set(ann).expect(404);
  });

  it('rate limits a visitor', async () => {
    const { code } = await share(ann, searchId);
    const from = (ip: string) =>
      request(e2e.http)
        .get(`/r/${code}`)
        .set('X-Forwarded-For', `${ip}, 10.0.0.1`);
    for (let i = 0; i < PUBLIC_SHARE_REQUESTS_PER_MINUTE; i++) {
      await from('198.51.100.7').expect(200);
    }
    await from('198.51.100.7').expect(429);
    await from('198.51.100.8').expect(200);
  });
});
