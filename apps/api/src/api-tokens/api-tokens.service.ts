import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';
import { ApiTokenScope } from 'src/generated/prisma/enums';
import { ApiToken, CreatedApiToken } from './entities/api-token.entity';
import { CreateApiTokenDto } from './dto/create-api-token.dto';

/** Every token starts with this, so it's recognisable (e.g. by secret scanners). */
export const TOKEN_PREFIX = 'blp_';
/** Characters of the token kept in plain text for the list ("blp_" + 4). */
const SHOWN_CHARS = TOKEN_PREFIX.length + 4;
/** Enough for a few agents and devices; stops runaway creation. */
export const MAX_TOKENS_PER_USER = 10;
/** lastUsedAt is written at most this often per token, not on every request. */
const LAST_USED_EVERY_MS = 5 * 60_000;

export const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

/** The user a valid token belongs to, and what it may do. */
export interface TokenOwner {
  userId: string;
  scope: ApiTokenScope;
}

/** A token's owner, or why it isn't accepted. */
export type TokenCheck =
  | { owner: TokenOwner }
  | { problem: 'invalid' | 'expired' };

const DAY_MS = 24 * 60 * 60_000;

const listed = {
  id: true,
  name: true,
  scope: true,
  prefix: true,
  createdAt: true,
  lastUsedAt: true,
  expiresAt: true,
} as const;

/**
 * Personal access tokens for AI agents (MCP). A token is "blp_" plus 32 random
 * bytes (base64url); only its SHA-256 hash is stored, so a database leak
 * doesn't leak usable tokens. Random 256-bit tokens don't need a slow hash.
 */
@Injectable()
export class ApiTokensService {
  constructor(private readonly prisma: PrismaService) {}

  list(userId: string): Promise<ApiToken[]> {
    return this.prisma.apiTokens.findMany({
      where: { userId },
      select: listed,
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(
    userId: string,
    { name, scope, expiresInDays }: CreateApiTokenDto,
  ): Promise<CreatedApiToken> {
    const expiresAt = expiresInDays
      ? new Date(Date.now() + expiresInDays * DAY_MS)
      : null;
    const token = TOKEN_PREFIX + randomBytes(32).toString('base64url');
    const row = await this.prisma.$transaction(async (tx) => {
      // FOR UPDATE on the user's row makes concurrent creates for the same
      // user wait here, so each one counts the tokens the others added and
      // the limit can't be passed by sending several requests at once.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
      const count = await tx.apiTokens.count({ where: { userId } });
      if (count >= MAX_TOKENS_PER_USER) {
        throw new BadRequestException(
          `You can have up to ${MAX_TOKENS_PER_USER} tokens. Revoke one you no longer use first.`,
        );
      }
      return tx.apiTokens.create({
        data: {
          userId,
          name,
          scope,
          tokenHash: hashToken(token),
          prefix: token.slice(0, SHOWN_CHARS),
          expiresAt,
        },
        select: listed,
      });
    });
    return { ...row, token };
  }

  /** Revokes (deletes) one of the user's tokens. */
  async revoke(userId: string, id: string): Promise<{ id: string }> {
    const { count } = await this.prisma.apiTokens.deleteMany({
      where: { id, userId },
    });
    if (count === 0) throw new NotFoundException('Token not found');
    return { id };
  }

  /** The owner of a token, or null when it's unknown, revoked or expired. */
  async authenticate(token: string): Promise<TokenOwner | null> {
    const result = await this.check(token);
    return 'owner' in result ? result.owner : null;
  }

  /** Like authenticate, but says whether a known token has expired. */
  async check(token: string): Promise<TokenCheck> {
    if (!token.startsWith(TOKEN_PREFIX)) return { problem: 'invalid' };
    const row = await this.prisma.apiTokens.findUnique({
      where: { tokenHash: hashToken(token) },
      select: {
        id: true,
        userId: true,
        scope: true,
        lastUsedAt: true,
        expiresAt: true,
      },
    });
    if (!row) return { problem: 'invalid' };
    const now = new Date();
    if (row.expiresAt && row.expiresAt <= now) return { problem: 'expired' };
    if (
      !row.lastUsedAt ||
      now.getTime() - row.lastUsedAt.getTime() > LAST_USED_EVERY_MS
    ) {
      // Best effort: a failed write must not fail the agent's request.
      await this.prisma.apiTokens
        .updateMany({ where: { id: row.id }, data: { lastUsedAt: now } })
        .catch(() => undefined);
    }
    return { owner: { userId: row.userId, scope: row.scope } };
  }
}
