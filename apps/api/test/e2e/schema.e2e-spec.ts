import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createE2eApp, resetDatabase, type E2eApp } from './helpers';

describe('Database and migrations (e2e)', () => {
  let e2e: E2eApp;

  beforeAll(async () => {
    e2e = await createE2eApp();
  });
  beforeEach(() => resetDatabase(e2e.prisma));
  afterAll(() => e2e.app.close());

  it('applied every committed migration', async () => {
    const committed = readdirSync(
      resolve(__dirname, '../../prisma/migrations'),
      {
        withFileTypes: true,
      },
    )
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();

    const applied = await e2e.prisma.$queryRawUnsafe<
      Array<{ migration_name: string }>
    >(
      'SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name',
    );

    expect(applied.map((row) => row.migration_name)).toEqual(committed);
  });

  it('serves a page stored in the database (GET /pages/:slug)', async () => {
    await e2e.prisma.pages.create({
      data: { slug: 'about', title: 'About', body: '# Hello' },
    });

    const res = await request(e2e.http).get('/api/pages/about').expect(200);
    expect(res.body).toMatchObject({
      slug: 'about',
      title: 'About',
      body: '# Hello',
    });
    await request(e2e.http).get('/api/pages/missing').expect(404);
  });
});
