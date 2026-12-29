import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { ApplicationService } from './application.service';
import { PrismaService } from 'src/prisma/prisma.service';
import { PaginationService } from 'src/common';
import { AiService } from './ai.service';
import { JobSearchService } from 'src/job-search/job-search.service';

const APP_ID = '6f1d1c1e-2b0a-4c8e-9f3e-1a2b3c4d5e6f';
const IV_ID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const SEARCH_ID = '3c2b1a09-8f7e-4d6c-9b5a-4f3e2d1c0b9a';
const OTHER_SEARCH_ID = '7e6d5c4b-3a29-4180-9f8e-7d6c5b4a3928';

/** Job searches: the user's current one is SEARCH_ID; any other id is "not theirs" unless set. */
const createJobSearchMock = () => ({
  currentId: vi.fn().mockResolvedValue(SEARCH_ID),
  assertOwned: vi.fn().mockResolvedValue(undefined),
});

/** Minimal Prisma mock; `$transaction(fn)` runs `fn` with the same mock. */
const createPrismaMock = () => {
  const prisma = {
    applications: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    userApplications: { findUnique: vi.fn(), create: vi.fn() },
    applicationStatusChanges: { create: vi.fn() },
    $queryRaw: vi.fn().mockResolvedValue([]),
    applicationInterviews: { findMany: vi.fn().mockResolvedValue([]) },
    interviews: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
    $transaction: vi.fn(),
  };
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) =>
    fn(prisma),
  );
  return prisma;
};

describe('ApplicationService', () => {
  let prisma: ReturnType<typeof createPrismaMock>;
  let jobSearches: ReturnType<typeof createJobSearchMock>;
  let service: ApplicationService;

  beforeEach(() => {
    prisma = createPrismaMock();
    jobSearches = createJobSearchMock();
    service = new ApplicationService(
      prisma as unknown as PrismaService,
      {} as PaginationService,
      {} as AiService,
      jobSearches as unknown as JobSearchService,
    );
    // findOne() is exercised elsewhere; here we only care about writes.
    vi.spyOn(service, 'findOne').mockImplementation((id) =>
      Promise.resolve({ id } as never),
    );
  });

  describe('create', () => {
    it('creates with the client id, links the user and returns the application', async () => {
      prisma.applications.findUnique.mockResolvedValue(null);
      prisma.applications.create.mockResolvedValue({ id: APP_ID });

      await expect(
        service.create('user-1', { id: APP_ID, name: 'IKEA', url: '' }),
      ).resolves.toEqual({ id: APP_ID });

      expect(prisma.applications.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          id: APP_ID,
          name: 'IKEA',
          url: '',
          // No search given: the current one.
          jobSearch: { connect: { id: SEARCH_ID } },
        }) as unknown,
      });
      expect(prisma.userApplications.create).toHaveBeenCalledWith({
        data: { userId: 'user-1', applicationId: APP_ID },
      });
    });

    it('rejects an id that belongs to another user (409)', async () => {
      prisma.applications.findUnique.mockResolvedValue({
        userApplications: [{ userId: 'someone-else' }],
      });

      await expect(
        service.create('user-1', { id: APP_ID, name: 'IKEA' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.applications.create).not.toHaveBeenCalled();
      expect(prisma.applications.update).not.toHaveBeenCalled();
    });

    it('treats re-sending an own id as an update (safe retry)', async () => {
      prisma.applications.findUnique.mockResolvedValue({
        userApplications: [{ userId: 'user-1' }],
      });
      prisma.userApplications.findUnique.mockResolvedValue({});

      await service.create('user-1', { id: APP_ID, name: 'IKEA v2' });

      expect(prisma.applications.create).not.toHaveBeenCalled();
      expect(prisma.applications.update).toHaveBeenCalledWith({
        where: { id: APP_ID },
        data: expect.objectContaining({ name: 'IKEA v2' }) as unknown,
      });
    });
  });

  describe('update', () => {
    it("404s when the application isn't the user's", async () => {
      prisma.userApplications.findUnique.mockResolvedValue(null);
      await expect(
        service.update(APP_ID, 'user-1', { favorite: true }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('updates only the fields sent, converting the applied date', async () => {
      prisma.userApplications.findUnique.mockResolvedValue({});
      await service.update(APP_ID, 'user-1', {
        favorite: true,
        createdAt: '2026-11-10T00:00:00.000Z',
      });
      expect(prisma.applications.update).toHaveBeenCalledWith({
        where: { id: APP_ID },
        data: {
          favorite: true,
          createdAt: new Date('2026-11-10T00:00:00.000Z'),
        },
      });
    });

    it('syncs interviews: updates kept, creates new, deletes removed', async () => {
      prisma.userApplications.findUnique.mockResolvedValue({});
      prisma.applicationInterviews.findMany.mockResolvedValue([
        { interviewId: IV_ID },
        { interviewId: 'old-interview' },
      ]);
      prisma.interviews.findUnique.mockResolvedValue(null);
      prisma.interviews.create.mockResolvedValue({ id: 'new-interview' });

      await service.update(APP_ID, 'user-1', {
        interviews: [
          { id: IV_ID, scheduledAt: '2026-11-25T13:00:00.000Z', name: 'Tech' },
          { scheduledAt: '2026-11-28T10:00:00.000Z' },
        ],
      });

      expect(prisma.interviews.update).toHaveBeenCalledWith({
        where: { id: IV_ID },
        data: expect.objectContaining({ name: 'Tech' }) as unknown,
      });
      expect(prisma.interviews.create).toHaveBeenCalledTimes(1);
      expect(prisma.interviews.deleteMany).toHaveBeenCalledWith({
        where: { id: { in: ['old-interview'] } },
      });
    });

    it('rejects an interview id that belongs to another application (409)', async () => {
      prisma.userApplications.findUnique.mockResolvedValue({});
      prisma.applicationInterviews.findMany.mockResolvedValue([]);
      prisma.interviews.findUnique.mockResolvedValue({ id: IV_ID });

      await expect(
        service.update(APP_ID, 'user-1', {
          interviews: [{ id: IV_ID, scheduledAt: '2026-11-25T13:00:00.000Z' }],
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.interviews.create).not.toHaveBeenCalled();
    });
  });

  describe('status history', () => {
    it('records the starting status when an application is created', async () => {
      const createdAt = new Date('2026-01-15T08:30:00.000Z');
      prisma.applications.findUnique.mockResolvedValue(null);
      prisma.applications.create.mockResolvedValue({
        id: APP_ID,
        status: 'INTERVIEW',
        createdAt,
      });

      await service.create('user-1', {
        name: 'IKEA',
        url: '',
        status: 'INTERVIEW',
        createdAt: createdAt.toISOString(),
      });

      expect(prisma.applicationStatusChanges.create).toHaveBeenCalledWith({
        data: {
          applicationId: APP_ID,
          fromStatus: null,
          toStatus: 'INTERVIEW',
          changedAt: createdAt,
        },
      });
    });

    it('records a change from the previous status', async () => {
      prisma.userApplications.findUnique.mockResolvedValue({});
      prisma.$queryRaw.mockResolvedValue([{ status: 'PENDING' }]);

      await service.update(APP_ID, 'user-1', { status: 'INTERVIEW' });

      // Read with a row lock, so concurrent updates can't both see the old status.
      const [sql] = prisma.$queryRaw.mock.calls[0] as [TemplateStringsArray];
      expect(sql.join('')).toContain('FOR UPDATE');

      expect(prisma.applicationStatusChanges.create).toHaveBeenCalledWith({
        data: {
          applicationId: APP_ID,
          fromStatus: 'PENDING',
          toStatus: 'INTERVIEW',
        },
      });
    });

    it('records nothing when the same status is sent again', async () => {
      prisma.userApplications.findUnique.mockResolvedValue({});
      prisma.$queryRaw.mockResolvedValue([{ status: 'INTERVIEW' }]);

      await service.update(APP_ID, 'user-1', {
        status: 'INTERVIEW',
        notes: 'Second round',
      });

      expect(prisma.applications.update).toHaveBeenCalled();
      expect(prisma.applicationStatusChanges.create).not.toHaveBeenCalled();
    });

    it("doesn't read or record anything when the status isn't sent", async () => {
      prisma.userApplications.findUnique.mockResolvedValue({});

      await service.update(APP_ID, 'user-1', { favorite: true });

      expect(prisma.$queryRaw).not.toHaveBeenCalled();
      expect(prisma.applicationStatusChanges.create).not.toHaveBeenCalled();
    });
  });

  describe('job searches', () => {
    it("creates in the given search after checking it is the user's", async () => {
      prisma.applications.findUnique.mockResolvedValue(null);
      prisma.applications.create.mockResolvedValue({ id: APP_ID });

      await service.create('user-1', {
        name: 'IKEA',
        url: '',
        jobSearchId: OTHER_SEARCH_ID,
      });

      expect(jobSearches.assertOwned).toHaveBeenCalledWith(
        'user-1',
        OTHER_SEARCH_ID,
      );
      expect(jobSearches.currentId).not.toHaveBeenCalled();
      expect(prisma.applications.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          jobSearch: { connect: { id: OTHER_SEARCH_ID } },
        }) as unknown,
      });
    });

    it("doesn't create in someone else's search", async () => {
      prisma.applications.findUnique.mockResolvedValue(null);
      jobSearches.assertOwned.mockRejectedValue(new NotFoundException());

      await expect(
        service.create('user-1', {
          name: 'IKEA',
          jobSearchId: OTHER_SEARCH_ID,
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.applications.create).not.toHaveBeenCalled();
    });

    it("moves an application to another of the user's searches", async () => {
      prisma.userApplications.findUnique.mockResolvedValue({});

      await service.update(APP_ID, 'user-1', { jobSearchId: OTHER_SEARCH_ID });

      expect(jobSearches.assertOwned).toHaveBeenCalledWith(
        'user-1',
        OTHER_SEARCH_ID,
      );
      expect(prisma.applications.update).toHaveBeenCalledWith({
        where: { id: APP_ID },
        data: { jobSearch: { connect: { id: OTHER_SEARCH_ID } } },
      });
    });

    it('moves an application to "current": resolved by the API, not the client', async () => {
      prisma.userApplications.findUnique.mockResolvedValue({});

      await service.update(APP_ID, 'user-1', { jobSearchId: 'current' });

      expect(jobSearches.currentId).toHaveBeenCalledWith('user-1');
      expect(jobSearches.assertOwned).not.toHaveBeenCalled();
      expect(prisma.applications.update).toHaveBeenCalledWith({
        where: { id: APP_ID },
        data: { jobSearch: { connect: { id: SEARCH_ID } } },
      });
    });

    it("doesn't move an application to someone else's search", async () => {
      prisma.userApplications.findUnique.mockResolvedValue({});
      jobSearches.assertOwned.mockRejectedValue(new NotFoundException());

      await expect(
        service.update(APP_ID, 'user-1', { jobSearchId: OTHER_SEARCH_ID }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.applications.update).not.toHaveBeenCalled();
    });

    it('treats a null jobSearchId as not sent (no 500)', async () => {
      prisma.userApplications.findUnique.mockResolvedValue({});
      prisma.applications.findUnique.mockResolvedValue(null);
      prisma.applications.create.mockResolvedValue({ id: APP_ID });
      const nullSearch = { jobSearchId: null as unknown as string };

      await service.update(APP_ID, 'user-1', { favorite: true, ...nullSearch });
      expect(prisma.applications.update).toHaveBeenCalledWith({
        where: { id: APP_ID },
        data: { favorite: true },
      });

      await service.create('user-1', { name: 'IKEA', ...nullSearch });
      expect(jobSearches.assertOwned).not.toHaveBeenCalled();
      expect(prisma.applications.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          jobSearch: { connect: { id: SEARCH_ID } },
        }) as unknown,
      });
    });

    it("doesn't touch the search when the update doesn't mention it", async () => {
      prisma.userApplications.findUnique.mockResolvedValue({});

      await service.update(APP_ID, 'user-1', { favorite: true });

      expect(jobSearches.assertOwned).not.toHaveBeenCalled();
      expect(prisma.applications.update).toHaveBeenCalledWith({
        where: { id: APP_ID },
        data: { favorite: true },
      });
    });
  });

  describe('remove', () => {
    it('deletes the interviews and the application', async () => {
      prisma.userApplications.findUnique.mockResolvedValue({});
      prisma.applicationInterviews.findMany.mockResolvedValue([
        { interviewId: IV_ID },
      ]);

      await expect(service.remove(APP_ID, 'user-1')).resolves.toEqual({
        id: APP_ID,
      });
      expect(prisma.interviews.deleteMany).toHaveBeenCalledWith({
        where: { id: { in: [IV_ID] } },
      });
      expect(prisma.applications.delete).toHaveBeenCalledWith({
        where: { id: APP_ID },
      });
    });
  });
});

describe('ApplicationService reads and AI parsing', () => {
  const ROW = {
    id: APP_ID,
    name: 'IKEA',
    description: '',
    url: '',
    notes: '',
    archived: false,
    status: 'REJECTED',
    _count: { interviews: 1 },
    interviews: [{ interview: { id: IV_ID, name: 'Screening' } }],
    statusChanges: [{ toStatus: 'PENDING' }, { toStatus: 'REJECTED' }],
  };

  /** Service with a real PaginationService and the given Prisma/AI fakes. */
  const setup = () => {
    const prisma = {
      userApplications: {
        findUnique: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
      },
      applications: { create: vi.fn() },
      applicationStatusChanges: { create: vi.fn() },
      $transaction: vi.fn(),
    };
    prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) =>
      fn(prisma),
    );
    const ai = { parseJobApplication: vi.fn() };
    const jobSearches = createJobSearchMock();
    const service = new ApplicationService(
      prisma as unknown as PrismaService,
      new PaginationService(),
      ai as unknown as AiService,
      jobSearches as unknown as JobSearchService,
    );
    return { service, prisma, ai, jobSearches };
  };

  describe('findOne', () => {
    it("404s when the application isn't the user's", async () => {
      const { service, prisma } = setup();
      prisma.userApplications.findUnique.mockResolvedValue(null);
      await expect(service.findOne(APP_ID, 'user-1')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('flattens interviews and adds interviewCount and reachedStatus', async () => {
      const { service, prisma } = setup();
      prisma.userApplications.findUnique.mockResolvedValue({
        application: ROW,
      });
      const { _count, interviews, statusChanges, ...rest } = ROW;
      void _count;
      void statusChanges;
      await expect(service.findOne(APP_ID, 'user-1')).resolves.toEqual({
        ...rest,
        interviewCount: 1,
        // Rejected, but an interview is saved: it got to Interview.
        reachedStatus: 'INTERVIEW',
        interviews: interviews.map((i) => i.interview),
      });
      expect(prisma.userApplications.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            userId_applicationId: { userId: 'user-1', applicationId: APP_ID },
          },
        }),
      );
    });
  });

  describe('findAll', () => {
    const joinRow = {
      userId: 'user-1',
      applicationId: APP_ID,
      application: ROW,
    };

    it("lists the user's active applications with counts, without interviews by default", async () => {
      const { service, prisma } = setup();
      prisma.userApplications.findMany.mockResolvedValue([joinRow]);
      prisma.userApplications.count.mockResolvedValue(1);

      const result = await service.findAll('user-1', {});

      const args = prisma.userApplications.findMany.mock.calls[0][0] as {
        where: unknown;
        include: { application: { include: Record<string, unknown> } };
      };
      expect(args.where).toEqual({
        userId: 'user-1',
        application: {
          archived: false,
          // Current search by default, plus older data without a search.
          OR: [{ jobSearchId: SEARCH_ID }, { jobSearchId: null }],
        },
      });
      expect(args.include.application.include).not.toHaveProperty('interviews');
      expect(result.data).toHaveLength(1);
      expect(result.data[0]).toMatchObject({
        userId: 'user-1',
        applicationId: APP_ID,
        application: {
          id: APP_ID,
          interviewCount: 1,
          reachedStatus: 'INTERVIEW',
        },
      });
      expect(result.data[0].application).not.toHaveProperty('interviews');
      expect(result.data[0].application).not.toHaveProperty('statusChanges');
      expect(result.meta.total).toBe(1);
    });

    it('includes flattened interviews and lists archived when asked', async () => {
      const { service, prisma } = setup();
      prisma.userApplications.findMany.mockResolvedValue([joinRow]);
      prisma.userApplications.count.mockResolvedValue(1);

      const result = await service.findAll('user-1', {}, true, true, 'all');

      expect(prisma.userApplications.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 'user-1', application: { archived: true } },
        }),
      );
      expect(result.data[0].application.interviews).toEqual([
        { id: IV_ID, name: 'Screening' },
      ]);
    });

    it("lists one search by id, after checking it is the user's", async () => {
      const { service, prisma, jobSearches } = setup();
      prisma.userApplications.findMany.mockResolvedValue([]);
      prisma.userApplications.count.mockResolvedValue(0);

      await service.findAll('user-1', {}, false, false, OTHER_SEARCH_ID);

      expect(jobSearches.assertOwned).toHaveBeenCalledWith(
        'user-1',
        OTHER_SEARCH_ID,
      );
      expect(prisma.userApplications.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            userId: 'user-1',
            application: { archived: false, jobSearchId: OTHER_SEARCH_ID },
          },
        }),
      );
    });
  });

  describe('createFromText', () => {
    it("returns null when the text isn't an application", async () => {
      const { service, prisma, ai } = setup();
      ai.parseJobApplication.mockResolvedValue(null);
      await expect(
        service.createFromText('user-1', { text: 'hello' }),
      ).resolves.toBeNull();
      expect(prisma.applications.create).not.toHaveBeenCalled();
    });

    it('returns null for a blank name', async () => {
      const { service, prisma, ai } = setup();
      ai.parseJobApplication.mockResolvedValue({ name: '   ' });
      await expect(
        service.createFromText('user-1', { text: 'x' }),
      ).resolves.toBeNull();
      expect(prisma.applications.create).not.toHaveBeenCalled();
    });

    it('trims and caps the parsed fields, then links the new application', async () => {
      const { service, prisma, ai } = setup();
      ai.parseJobApplication.mockResolvedValue({
        name: `  ${'N'.repeat(250)}  `,
        description: 'D'.repeat(1200),
        notes: 42, // not a string: dropped
      });
      const createdAt = new Date('2026-12-04T10:00:00.000Z');
      prisma.applications.create.mockResolvedValue({
        id: APP_ID,
        status: 'PENDING',
        createdAt,
      });

      await expect(
        service.createFromText('user-1', {
          text: 'x',
          url: 'https://jobs.example/1',
        }),
      ).resolves.toEqual({ id: APP_ID, status: 'PENDING', createdAt });

      expect(prisma.applications.create).toHaveBeenCalledWith({
        data: {
          jobSearch: { connect: { id: SEARCH_ID } },
          name: 'N'.repeat(200),
          description: 'D'.repeat(1000),
          url: 'https://jobs.example/1',
          notes: '',
        },
      });
      expect(prisma.userApplications.create).toHaveBeenCalledWith({
        data: { userId: 'user-1', applicationId: APP_ID },
      });
      expect(prisma.applicationStatusChanges.create).toHaveBeenCalledWith({
        data: {
          applicationId: APP_ID,
          fromStatus: null,
          toStatus: 'PENDING',
          changedAt: createdAt,
        },
      });
    });
  });
});
