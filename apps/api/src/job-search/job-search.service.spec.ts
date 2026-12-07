import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { JobSearchService } from './job-search.service';

const uniqueViolation = () =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });

const row = (over: Record<string, unknown> = {}) => ({
  id: 's1',
  userId: 'user-1',
  name: '',
  startedAt: new Date('2026-12-01'),
  endedAt: null,
  outcome: null,
  createdAt: new Date('2026-12-01'),
  updatedAt: new Date('2026-12-01'),
  _count: { applications: 3 },
  ...over,
});

const createPrismaMock = () => {
  const prisma = {
    applications: { updateMany: vi.fn() },
    jobSearches: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    $transaction: vi.fn(),
  };
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) =>
    fn(prisma),
  );
  return prisma;
};

describe('JobSearchService', () => {
  let prisma: ReturnType<typeof createPrismaMock>;
  let service: JobSearchService;

  beforeEach(() => {
    prisma = createPrismaMock();
    service = new JobSearchService(prisma as unknown as PrismaService);
  });

  describe('currentId', () => {
    it('returns the current search', async () => {
      prisma.jobSearches.findFirst.mockResolvedValue({ id: 's1' });
      await expect(service.currentId('user-1')).resolves.toBe('s1');
      expect(prisma.jobSearches.findFirst).toHaveBeenCalledWith({
        where: { userId: 'user-1', endedAt: null },
        select: { id: true },
      });
      expect(prisma.jobSearches.create).not.toHaveBeenCalled();
    });

    it('creates one for a user who has none', async () => {
      prisma.jobSearches.findFirst.mockResolvedValue(null);
      prisma.jobSearches.create.mockResolvedValue({ id: 's-new' });
      await expect(service.currentId('user-1')).resolves.toBe('s-new');
      expect(prisma.jobSearches.create).toHaveBeenCalledWith({
        data: { userId: 'user-1' },
        select: { id: true },
      });
    });

    it('uses the one a parallel request just created', async () => {
      prisma.jobSearches.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 's-winner' });
      prisma.jobSearches.create.mockRejectedValue(uniqueViolation());
      await expect(service.currentId('user-1')).resolves.toBe('s-winner');
    });
  });

  describe('start', () => {
    it('ends the current search with the outcome and starts a new one', async () => {
      prisma.jobSearches.findFirst.mockResolvedValue({ id: 's1' });
      prisma.jobSearches.create.mockResolvedValue(
        row({ id: 's2', name: 'Spring', _count: { applications: 0 } }),
      );

      const result = await service.start('user-1', {
        name: 'Spring',
        outcome: 'PAUSED',
      });

      // Applications without a search end with the current one.
      expect(prisma.applications.updateMany).toHaveBeenCalledWith({
        where: {
          jobSearchId: null,
          userApplications: { some: { userId: 'user-1' } },
        },
        data: { jobSearchId: 's1' },
      });
      expect(prisma.jobSearches.updateMany).toHaveBeenCalledWith({
        where: { id: 's1', endedAt: null },
        data: { endedAt: expect.any(Date) as unknown, outcome: 'PAUSED' },
      });
      expect(prisma.jobSearches.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: { userId: 'user-1', name: 'Spring' } }),
      );
      expect(result).toEqual({
        id: 's2',
        name: 'Spring',
        startedAt: new Date('2026-12-01'),
        endedAt: null,
        outcome: null,
        applicationCount: 0,
      });
    });

    it('keeps applications without a search in the ending search', async () => {
      prisma.jobSearches.findFirst.mockResolvedValue({ id: 's1' });
      prisma.jobSearches.create.mockResolvedValue(row({ id: 's2' }));

      await service.start('user-1', {});

      expect(prisma.applications.updateMany).toHaveBeenCalledWith({
        where: {
          jobSearchId: null,
          userApplications: { some: { userId: 'user-1' } },
        },
        data: { jobSearchId: 's1' },
      });
      // Before the search ends, inside the same transaction.
      expect(
        prisma.applications.updateMany.mock.invocationCallOrder[0],
      ).toBeLessThan(prisma.jobSearches.updateMany.mock.invocationCallOrder[0]);
    });

    it('has nothing to keep for a user without a current search', async () => {
      prisma.jobSearches.findFirst.mockResolvedValue(null);
      prisma.jobSearches.create.mockResolvedValue(row({ id: 's2' }));

      await service.start('user-1', {});

      expect(prisma.applications.updateMany).not.toHaveBeenCalled();
    });

    it('409s when another start won the race', async () => {
      prisma.jobSearches.create.mockRejectedValue(uniqueViolation());
      await expect(service.start('user-1', {})).rejects.toBeInstanceOf(
        ConflictException,
      );
    });
  });

  describe('update', () => {
    it('renames a search', async () => {
      prisma.jobSearches.findFirst.mockResolvedValue({ endedAt: null });
      prisma.jobSearches.update.mockResolvedValue(row({ name: 'Spring' }));

      await service.update('user-1', 's1', { name: 'Spring' });

      expect(prisma.jobSearches.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 's1' },
          data: { name: 'Spring' },
        }),
      );
    });

    it('sets the outcome of an ended search', async () => {
      prisma.jobSearches.findFirst.mockResolvedValue({
        endedAt: new Date('2026-12-05'),
      });
      prisma.jobSearches.update.mockResolvedValue(row({ outcome: 'OFFER' }));

      await service.update('user-1', 's1', { outcome: 'OFFER' });

      expect(prisma.jobSearches.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { outcome: 'OFFER' } }),
      );
    });

    it('400s for an outcome on the current search', async () => {
      prisma.jobSearches.findFirst.mockResolvedValue({ endedAt: null });

      await expect(
        service.update('user-1', 's1', { outcome: 'OFFER' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.jobSearches.update).not.toHaveBeenCalled();
    });

    it("404s for someone else's search", async () => {
      prisma.jobSearches.findFirst.mockResolvedValue(null);

      await expect(
        service.update('user-1', 's1', { name: 'X' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('findAll', () => {
    it('makes sure a current search exists, then lists newest first with counts', async () => {
      prisma.jobSearches.findFirst.mockResolvedValue({ id: 's1' });
      prisma.jobSearches.findMany.mockResolvedValue([row()]);

      const result = await service.findAll('user-1');

      expect(prisma.jobSearches.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 'user-1' },
          orderBy: { startedAt: 'desc' },
        }),
      );
      expect(result).toEqual([
        expect.objectContaining({ applicationCount: 3 }),
      ]);
    });

    it('first puts applications without a search into the current one, so counts match the lists', async () => {
      prisma.jobSearches.findFirst.mockResolvedValue({ id: 's1' });
      prisma.jobSearches.findMany.mockResolvedValue([row()]);

      await service.findAll('user-1');

      expect(prisma.applications.updateMany).toHaveBeenCalledWith({
        where: {
          jobSearchId: null,
          userApplications: { some: { userId: 'user-1' } },
        },
        data: { jobSearchId: 's1' },
      });
      expect(
        prisma.applications.updateMany.mock.invocationCallOrder[0],
      ).toBeLessThan(prisma.jobSearches.findMany.mock.invocationCallOrder[0]);
    });
  });

  describe('update and ownership', () => {
    it("404s for someone else's search", async () => {
      prisma.jobSearches.findFirst.mockResolvedValue(null);
      await expect(
        service.update('user-1', 's-other', { name: 'x' }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.jobSearches.update).not.toHaveBeenCalled();
    });

    it('ignores a null name (no 500) but lets a null outcome clear it', async () => {
      prisma.jobSearches.findFirst.mockResolvedValue({ id: 's1' });
      prisma.jobSearches.update.mockResolvedValue(row());
      await service.update('user-1', 's1', {
        name: null as unknown as string,
        outcome: null as unknown as undefined,
      });
      expect(prisma.jobSearches.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { outcome: null } }),
      );
    });

    it('updates only the fields sent', async () => {
      prisma.jobSearches.findFirst.mockResolvedValue({ id: 's1' });
      prisma.jobSearches.update.mockResolvedValue(row({ name: 'Renamed' }));
      await service.update('user-1', 's1', { name: 'Renamed' });
      expect(prisma.jobSearches.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 's1' },
          data: { name: 'Renamed' },
        }),
      );
    });
  });
});
