import { describe, it, expect, vi } from 'vitest';
import { PaginationService } from './pagination.service';

/** A fake Prisma delegate returning `rows` and `total`. */
const delegate = (rows: unknown[] = [], total = rows.length) => ({
  findMany: vi.fn().mockResolvedValue(rows),
  count: vi.fn().mockResolvedValue(total),
});

const service = new PaginationService();

describe('PaginationService.paginate', () => {
  it('defaults to page 1, 10 per page, newest first, no search', async () => {
    const model = delegate([{ id: 1 }]);
    await service.paginate({ model, where: { userId: 'u1' } }, {});

    expect(model.findMany).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      include: undefined,
      select: undefined,
      orderBy: { createdAt: 'desc' },
      skip: 0,
      take: 10,
    });
    expect(model.count).toHaveBeenCalledWith({ where: { userId: 'u1' } });
  });

  it('skips to the requested page and sorts as asked', async () => {
    const model = delegate();
    await service.paginate(
      { model },
      { page: 3, limit: 20, sortBy: 'name', sortOrder: 'asc' },
    );
    expect(model.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: { name: 'asc' },
        skip: 40,
        take: 20,
      }),
    );
  });

  it('sorts by a related field ("parent.field")', async () => {
    const model = delegate();
    await service.paginate(
      { model },
      { sortBy: 'application.createdAt', sortOrder: 'asc' },
    );
    expect(model.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: { application: { createdAt: 'asc' } },
      }),
    );
  });

  it('searches the given fields case-insensitively, keeping the base filter', async () => {
    const model = delegate();
    await service.paginate(
      { model, where: { archived: false }, searchFields: ['name', 'notes'] },
      { search: 'ikea' },
    );
    const where = {
      archived: false,
      OR: [
        { name: { contains: 'ikea', mode: 'insensitive' } },
        { notes: { contains: 'ikea', mode: 'insensitive' } },
      ],
    };
    expect(model.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where }),
    );
    expect(model.count).toHaveBeenCalledWith({ where });
  });

  it('applies transform to every row', async () => {
    const model = delegate([{ n: 1 }, { n: 2 }]);
    const result = await service.paginate(
      { model, transform: (row: { n: number }) => row.n * 10 },
      {},
    );
    expect(result.data).toEqual([10, 20]);
  });

  it.each([
    // page, limit, total → totalPages, hasNext, hasPrev
    [1, 10, 0, 0, false, false],
    [1, 10, 10, 1, false, false],
    [1, 10, 25, 3, true, false],
    [2, 10, 25, 3, true, true],
    [3, 10, 25, 3, false, true],
  ])(
    'meta for page %i, limit %i, total %i',
    async (page, limit, total, totalPages, hasNext, hasPrev) => {
      const result = await service.paginate(
        { model: delegate([], total) },
        { page, limit },
      );
      expect(result.meta).toEqual({
        page,
        limit,
        total,
        totalPages,
        hasNext,
        hasPrev,
      });
    },
  );
});

describe('PaginationService.paginateNested', () => {
  it('searches and sorts on the nested model', async () => {
    const model = delegate();
    await service.paginateNested(
      {
        nestedModel: model,
        nestedWhere: { userId: 'u1' },
        nestedInclude: { application: true },
        nestedPath: 'application',
        searchFields: ['name'],
      },
      { search: 'ikea', sortBy: 'name', sortOrder: 'asc', page: 2, limit: 5 },
    );
    const where = {
      userId: 'u1',
      application: {
        OR: [{ name: { contains: 'ikea', mode: 'insensitive' } }],
      },
    };
    expect(model.findMany).toHaveBeenCalledWith({
      where,
      include: { application: true },
      select: undefined,
      orderBy: { application: { name: 'asc' } },
      skip: 5,
      take: 5,
    });
    expect(model.count).toHaveBeenCalledWith({ where });
  });

  // KNOWN BUG: the search filter overwrites `nestedWhere.application`, so
  // ApplicationService.findAll loses `archived` while searching (archived
  // applications show up in the active list). `it.fails` passes while the bug
  // exists; once it's fixed this starts failing: then change it to `it`.
  it.fails('a search keeps a filter on the same nested path', async () => {
    const model = delegate();
    await service.paginateNested(
      {
        nestedModel: model,
        nestedWhere: { userId: 'u1', application: { archived: false } },
        nestedPath: 'application',
        searchFields: ['name'],
      },
      { search: 'ikea' },
    );
    expect(model.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 'u1',
          application: {
            archived: false,
            OR: [{ name: { contains: 'ikea', mode: 'insensitive' } }],
          },
        },
      }),
    );
  });

  it('transforms rows and computes meta', async () => {
    const model = delegate([{ application: { id: 'a' } }], 11);
    const result = await service.paginateNested(
      {
        nestedModel: model,
        nestedPath: 'application',
        transform: (row: { application: { id: string } }) => row.application.id,
      },
      { limit: 10 },
    );
    expect(result).toEqual({
      data: ['a'],
      meta: {
        page: 1,
        limit: 10,
        total: 11,
        totalPages: 2,
        hasNext: true,
        hasPrev: false,
      },
    });
  });
});
