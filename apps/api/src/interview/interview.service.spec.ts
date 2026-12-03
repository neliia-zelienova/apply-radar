import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';
import { InterviewService } from './interview.service';
import { Interview } from './entities/interview.entity';

const createPrismaMock = () => ({
  userApplications: { findUnique: vi.fn(), findMany: vi.fn() },
  applicationInterviews: { findMany: vi.fn() },
  interviews: {
    create: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
});

const INTERVIEW = {
  id: 'iv-1',
  name: 'Screening',
  notes: null,
  locationLink: null,
  scheduledAt: new Date('2026-12-10T10:00:00Z'),
  createdAt: new Date('2026-12-01T00:00:00Z'),
  updatedAt: new Date('2026-12-01T00:00:00Z'),
};

/** An interview row linked to one application owned by `ownerId`. */
const linkedTo = (ownerId: string) => ({
  ...INTERVIEW,
  applicationInterviews: [
    { application: { userApplications: [{ userId: ownerId }] } },
  ],
});

describe('InterviewService', () => {
  let prisma: ReturnType<typeof createPrismaMock>;
  let service: InterviewService;

  beforeEach(() => {
    prisma = createPrismaMock();
    service = new InterviewService(prisma as unknown as PrismaService);
  });

  describe('create', () => {
    const body = { name: 'Screening', scheduledAt: '2026-12-10T10:00:00Z' };

    it("404s when the application isn't the user's", async () => {
      prisma.userApplications.findUnique.mockResolvedValue(null);
      await expect(
        service.create('app-1', 'user-1', body as never),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.interviews.create).not.toHaveBeenCalled();
    });

    it('creates the interview linked to the application', async () => {
      prisma.userApplications.findUnique.mockResolvedValue({});
      prisma.interviews.create.mockResolvedValue(INTERVIEW);

      await expect(
        service.create('app-1', 'user-1', body as never),
      ).resolves.toEqual(INTERVIEW);
      expect(prisma.userApplications.findUnique).toHaveBeenCalledWith({
        where: {
          userId_applicationId: { userId: 'user-1', applicationId: 'app-1' },
        },
      });
      expect(prisma.interviews.create).toHaveBeenCalledWith({
        data: {
          ...body,
          scheduledAt: new Date(body.scheduledAt),
          applicationInterviews: { create: { applicationId: 'app-1' } },
        },
      });
    });
  });

  it("findAll returns the interviews of the user's applications", async () => {
    prisma.userApplications.findMany.mockResolvedValue([
      { applicationId: 'app-1' },
      { applicationId: 'app-2' },
    ]);
    prisma.applicationInterviews.findMany.mockResolvedValue([
      { interview: INTERVIEW },
    ]);

    const result = await service.findAll('user-1');

    expect(prisma.applicationInterviews.findMany).toHaveBeenCalledWith({
      where: { applicationId: { in: ['app-1', 'app-2'] } },
      include: { interview: true },
    });
    expect(result).toEqual([new Interview(INTERVIEW)]);
    expect(result[0]).toBeInstanceOf(Interview);
  });

  describe('findOne', () => {
    it('404s for an unknown interview', async () => {
      prisma.interviews.findUnique.mockResolvedValue(null);
      await expect(service.findOne('iv-x', 'user-1')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it("403s for another user's interview", async () => {
      prisma.interviews.findUnique.mockResolvedValue(linkedTo('someone-else'));
      await expect(service.findOne('iv-1', 'user-1')).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it("returns the user's interview", async () => {
      prisma.interviews.findUnique.mockResolvedValue(linkedTo('user-1'));
      await expect(service.findOne('iv-1', 'user-1')).resolves.toBeInstanceOf(
        Interview,
      );
    });
  });

  describe('update', () => {
    it("doesn't touch another user's interview", async () => {
      prisma.interviews.findUnique.mockResolvedValue(linkedTo('someone-else'));
      await expect(
        service.update('iv-1', 'user-1', { notes: 'x' }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.interviews.update).not.toHaveBeenCalled();
    });

    it('updates only the fields sent, converting the date', async () => {
      prisma.interviews.findUnique.mockResolvedValue(linkedTo('user-1'));
      prisma.interviews.update.mockResolvedValue(INTERVIEW);

      await service.update('iv-1', 'user-1', {
        notes: 'Bring portfolio',
        scheduledAt: '2026-12-11T09:00:00Z',
      });

      expect(prisma.interviews.update).toHaveBeenCalledWith({
        where: { id: 'iv-1' },
        data: {
          notes: 'Bring portfolio',
          scheduledAt: new Date('2026-12-11T09:00:00Z'),
        },
      });
    });

    it('can clear the notes (null is sent through)', async () => {
      prisma.interviews.findUnique.mockResolvedValue(linkedTo('user-1'));
      prisma.interviews.update.mockResolvedValue(INTERVIEW);
      await service.update('iv-1', 'user-1', { notes: null } as never);
      expect(prisma.interviews.update).toHaveBeenCalledWith({
        where: { id: 'iv-1' },
        data: { notes: null },
      });
    });
  });

  describe('remove', () => {
    it("doesn't delete another user's interview", async () => {
      prisma.interviews.findUnique.mockResolvedValue(linkedTo('someone-else'));
      await expect(service.remove('iv-1', 'user-1')).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(prisma.interviews.delete).not.toHaveBeenCalled();
    });

    it("deletes the user's interview", async () => {
      prisma.interviews.findUnique.mockResolvedValue(linkedTo('user-1'));
      prisma.interviews.delete.mockResolvedValue(INTERVIEW);
      await expect(service.remove('iv-1', 'user-1')).resolves.toEqual(
        INTERVIEW,
      );
      expect(prisma.interviews.delete).toHaveBeenCalledWith({
        where: { id: 'iv-1' },
      });
    });
  });
});
