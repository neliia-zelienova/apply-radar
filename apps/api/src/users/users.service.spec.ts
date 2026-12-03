import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';
import { UsersService } from './users.service';
import { AvatarDto } from './dto/avatar.dto';

/** Prisma mock; `$transaction(fn)` runs `fn` with the same mock. */
const createPrismaMock = () => {
  const prisma = {
    users: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    userApplications: { findMany: vi.fn() },
    applicationInterviews: { findMany: vi.fn() },
    interviews: { deleteMany: vi.fn() },
    applications: { deleteMany: vi.fn() },
    $transaction: vi.fn(),
  };
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) =>
    fn(prisma),
  );
  return prisma;
};

const AVATAR: AvatarDto = {
  source: 'icon',
  icon: 'Fox',
  color: 'rgba(255,255,255,1)',
  background: '#0d9488',
};

describe('UsersService', () => {
  let prisma: ReturnType<typeof createPrismaMock>;
  let service: UsersService;

  beforeEach(() => {
    prisma = createPrismaMock();
    service = new UsersService(prisma as unknown as PrismaService);
  });

  it('findUserByOauthId looks the user up by Google subject', async () => {
    prisma.users.findUnique.mockResolvedValue({ id: 'u1' });
    await expect(service.findUserByOauthId('sub-1')).resolves.toEqual({
      id: 'u1',
    });
    expect(prisma.users.findUnique).toHaveBeenCalledWith({
      where: { oauthId: 'sub-1' },
    });
  });

  it('createUser is idempotent (upsert, no changes for an existing user)', async () => {
    prisma.users.upsert.mockResolvedValue({ id: 'u1', oauthId: 'sub-1' });
    await service.createUser('sub-1');
    expect(prisma.users.upsert).toHaveBeenCalledWith({
      where: { oauthId: 'sub-1' },
      update: {},
      create: { oauthId: 'sub-1' },
    });
  });

  describe('getAvatar', () => {
    it('returns the stored avatar', async () => {
      prisma.users.findUnique.mockResolvedValue({ avatar: AVATAR });
      await expect(service.getAvatar('u1')).resolves.toEqual(AVATAR);
      expect(prisma.users.findUnique).toHaveBeenCalledWith({
        where: { id: 'u1' },
        select: { avatar: true },
      });
    });

    it('returns null when none is set', async () => {
      prisma.users.findUnique.mockResolvedValue({ avatar: null });
      await expect(service.getAvatar('u1')).resolves.toBeNull();
    });

    it('404s for an unknown user', async () => {
      prisma.users.findUnique.mockResolvedValue(null);
      await expect(service.getAvatar('nope')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  it('setAvatar stores only the declared fields', async () => {
    const withExtra = { ...AVATAR, admin: true } as AvatarDto;
    await expect(service.setAvatar('u1', withExtra)).resolves.toEqual(AVATAR);
    expect(prisma.users.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { avatar: AVATAR },
    });
  });

  it('deleteUser deletes by id', async () => {
    prisma.users.delete.mockResolvedValue({ id: 'u1' });
    await expect(service.deleteUser('u1')).resolves.toEqual({ id: 'u1' });
    expect(prisma.users.delete).toHaveBeenCalledWith({ where: { id: 'u1' } });
  });

  it("deleteUserWithData removes the user's applications and their interviews in one transaction", async () => {
    prisma.userApplications.findMany.mockResolvedValue([
      { applicationId: 'a1' },
      { applicationId: 'a2' },
    ]);
    prisma.applicationInterviews.findMany.mockResolvedValue([
      { interviewId: 'i1' },
    ]);

    await service.deleteUserWithData('u1');

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.userApplications.findMany).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      select: { applicationId: true },
    });
    expect(prisma.applicationInterviews.findMany).toHaveBeenCalledWith({
      where: { applicationId: { in: ['a1', 'a2'] } },
      select: { interviewId: true },
    });
    expect(prisma.interviews.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['i1'] } },
    });
    expect(prisma.applications.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['a1', 'a2'] } },
    });
    expect(prisma.users.deleteMany).toHaveBeenCalledWith({
      where: { id: 'u1' },
    });
    // Data rows go before the user (only join rows cascade from users).
    const order = (fn: { mock: { invocationCallOrder: number[] } }) =>
      fn.mock.invocationCallOrder[0];
    expect(order(prisma.interviews.deleteMany)).toBeLessThan(
      order(prisma.users.deleteMany),
    );
    expect(order(prisma.applications.deleteMany)).toBeLessThan(
      order(prisma.users.deleteMany),
    );
  });
});
