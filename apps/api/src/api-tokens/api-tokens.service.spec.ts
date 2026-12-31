import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';
import {
  ApiTokensService,
  hashToken,
  MAX_TOKENS_PER_USER,
  TOKEN_PREFIX,
} from './api-tokens.service';

/** Minimal Prisma mock; `$transaction(fn)` runs `fn` with the same mock. */
const createPrismaMock = () => {
  const prisma = {
    apiTokens: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      deleteMany: vi.fn(),
      updateMany: vi.fn(),
    },
    $queryRaw: vi.fn().mockResolvedValue([]),
    $transaction: vi.fn(),
  };
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) =>
    fn(prisma),
  );
  return prisma;
};

describe('ApiTokensService', () => {
  let prisma: ReturnType<typeof createPrismaMock>;
  let service: ApiTokensService;

  beforeEach(() => {
    prisma = createPrismaMock();
    service = new ApiTokensService(prisma as unknown as PrismaService);
  });

  describe('create', () => {
    beforeEach(() => {
      prisma.apiTokens.count.mockResolvedValue(0);
      prisma.apiTokens.create.mockImplementation(
        ({ data }: { data: Record<string, unknown> }) =>
          Promise.resolve({
            id: 't1',
            name: data.name,
            scope: data.scope,
            prefix: data.prefix,
          }),
      );
    });

    it('returns a new random token once and stores only its hash', async () => {
      const created = await service.create('user-1', {
        name: 'Claude',
        scope: 'WRITE',
      });
      expect(created.token).toMatch(/^blp_[A-Za-z0-9_-]{43}$/);
      const { data } = prisma.apiTokens.create.mock.calls[0][0] as {
        data: Record<string, unknown>;
      };
      expect(data).toEqual({
        userId: 'user-1',
        name: 'Claude',
        scope: 'WRITE',
        tokenHash: hashToken(created.token),
        prefix: created.token.slice(0, 8),
        expiresAt: null,
      });
      expect(JSON.stringify(data)).not.toContain(created.token);
    });

    it('sets the expiry from expiresInDays (none when left out)', async () => {
      const before = Date.now();
      await service.create('user-1', {
        name: 'x',
        scope: 'READ',
        expiresInDays: 30,
      });
      const { data } = prisma.apiTokens.create.mock.calls[0][0] as {
        data: { expiresAt: Date };
      };
      const days = (data.expiresAt.getTime() - before) / (24 * 60 * 60_000);
      expect(days).toBeGreaterThanOrEqual(30);
      expect(days).toBeLessThan(30.01);
    });

    it('makes a different token every time', async () => {
      const a = await service.create('user-1', { name: 'a', scope: 'READ' });
      const b = await service.create('user-1', { name: 'b', scope: 'READ' });
      expect(a.token).not.toBe(b.token);
    });

    it(`refuses more than ${MAX_TOKENS_PER_USER} tokens`, async () => {
      prisma.apiTokens.count.mockResolvedValue(MAX_TOKENS_PER_USER);
      await expect(
        service.create('user-1', { name: 'x', scope: 'READ' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.apiTokens.create).not.toHaveBeenCalled();
    });

    it("counts under a lock on the user's row, so parallel creates can't pass the limit", async () => {
      await service.create('user-1', { name: 'x', scope: 'READ' });
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      const [sql] = prisma.$queryRaw.mock.calls[0] as [TemplateStringsArray];
      expect(sql.join('')).toContain('FOR UPDATE');
      expect(prisma.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
        prisma.apiTokens.count.mock.invocationCallOrder[0],
      );
    });
  });

  describe('revoke', () => {
    it("only deletes the user's own token", async () => {
      prisma.apiTokens.deleteMany.mockResolvedValue({ count: 1 });
      await expect(service.revoke('user-1', 't1')).resolves.toEqual({
        id: 't1',
      });
      expect(prisma.apiTokens.deleteMany).toHaveBeenCalledWith({
        where: { id: 't1', userId: 'user-1' },
      });
    });

    it('404s for an unknown or foreign token', async () => {
      prisma.apiTokens.deleteMany.mockResolvedValue({ count: 0 });
      await expect(service.revoke('user-1', 't9')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('authenticate', () => {
    const token = `${TOKEN_PREFIX}abc`;

    it('returns the owner and scope of a known token', async () => {
      prisma.apiTokens.findUnique.mockResolvedValue({
        id: 't1',
        userId: 'user-1',
        scope: 'READ',
        lastUsedAt: new Date(),
      });
      await expect(service.authenticate(token)).resolves.toEqual({
        userId: 'user-1',
        scope: 'READ',
      });
      expect(prisma.apiTokens.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { tokenHash: hashToken(token) } }),
      );
    });

    it('rejects unknown tokens and anything without the prefix', async () => {
      prisma.apiTokens.findUnique.mockResolvedValue(null);
      await expect(service.authenticate(token)).resolves.toBeNull();
      await expect(
        service.authenticate('eyJhbGciOi.jwt.like'),
      ).resolves.toBeNull();
      expect(prisma.apiTokens.findUnique).toHaveBeenCalledTimes(1);
    });

    it('records use at most every few minutes', async () => {
      prisma.apiTokens.updateMany.mockResolvedValue({ count: 1 });
      prisma.apiTokens.findUnique.mockResolvedValue({
        id: 't1',
        userId: 'u',
        scope: 'READ',
        lastUsedAt: new Date(Date.now() - 60_000),
      });
      await service.authenticate(token);
      expect(prisma.apiTokens.updateMany).not.toHaveBeenCalled();

      prisma.apiTokens.findUnique.mockResolvedValue({
        id: 't1',
        userId: 'u',
        scope: 'READ',
        lastUsedAt: new Date(Date.now() - 10 * 60_000),
      });
      await service.authenticate(token);
      prisma.apiTokens.findUnique.mockResolvedValue({
        id: 't1',
        userId: 'u',
        scope: 'READ',
        lastUsedAt: null,
      });
      await service.authenticate(token);
      expect(prisma.apiTokens.updateMany).toHaveBeenCalledTimes(2);
    });

    it('refuses an expired token, and says so in check()', async () => {
      prisma.apiTokens.findUnique.mockResolvedValue({
        id: 't1',
        userId: 'u',
        scope: 'WRITE',
        lastUsedAt: null,
        expiresAt: new Date(Date.now() - 1000),
      });
      await expect(service.authenticate(token)).resolves.toBeNull();
      await expect(service.check(token)).resolves.toEqual({
        problem: 'expired',
      });
      expect(prisma.apiTokens.updateMany).not.toHaveBeenCalled();
    });

    it('accepts a token until it expires', async () => {
      prisma.apiTokens.updateMany.mockResolvedValue({ count: 1 });
      prisma.apiTokens.findUnique.mockResolvedValue({
        id: 't1',
        userId: 'u',
        scope: 'READ',
        lastUsedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
      });
      await expect(service.check(token)).resolves.toEqual({
        owner: { userId: 'u', scope: 'READ' },
      });
    });

    it('still authenticates when recording use fails', async () => {
      prisma.apiTokens.findUnique.mockResolvedValue({
        id: 't1',
        userId: 'u',
        scope: 'WRITE',
        lastUsedAt: null,
      });
      prisma.apiTokens.updateMany.mockRejectedValue(new Error('db down'));
      await expect(service.authenticate(token)).resolves.toEqual({
        userId: 'u',
        scope: 'WRITE',
      });
    });
  });
});
