import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';
import { Prisma } from 'src/generated/prisma/client';
import { JobSearch } from './entities/job-search.entity';
import { StartJobSearchDto } from './dto/start-job-search.dto';
import { UpdateJobSearchDto } from './dto/update-job-search.dto';

type Db = PrismaService | Prisma.TransactionClient;

/** Stands for the user's current search where an id is expected. */
export const CURRENT_JOB_SEARCH = 'current';

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === 'P2002';

const withCount = {
  _count: { select: { applications: true } },
} as const;

type Row = Prisma.JobSearchesGetPayload<{ include: typeof withCount }>;

const toJobSearch = ({ _count, ...row }: Row): JobSearch => ({
  id: row.id,
  name: row.name,
  startedAt: row.startedAt,
  endedAt: row.endedAt,
  outcome: row.outcome,
  applicationCount: _count.applications,
});

/**
 * Job searches: periods of looking for a job. A user always has exactly one
 * current search (endedAt null; a partial unique index enforces "at most one"),
 * created on first use.
 */
@Injectable()
export class JobSearchService {
  constructor(private readonly prisma: PrismaService) {}

  /** The user's searches, newest first (the current one included). */
  async findAll(userId: string): Promise<JobSearch[]> {
    const currentId = await this.currentId(userId);
    // So the counts match what the lists show.
    await this.attachUnassigned(this.prisma, userId, currentId);
    const rows = await this.prisma.jobSearches.findMany({
      where: { userId },
      include: withCount,
      orderBy: { startedAt: 'desc' },
    });
    return rows.map(toJobSearch);
  }

  /**
   * Id of the user's current search, creating it if there is none (new users).
   * Two requests creating it at once: the loser re-reads the winner's.
   */
  async currentId(userId: string, db: Db = this.prisma): Promise<string> {
    const find = () =>
      db.jobSearches.findFirst({
        where: { userId, endedAt: null },
        select: { id: true },
      });
    const existing = await find();
    if (existing) return existing.id;
    try {
      const created = await db.jobSearches.create({
        data: { userId },
        select: { id: true },
      });
      return created.id;
    } catch (error) {
      // Inside a transaction a failed statement aborts it, so only retry outside one.
      if (!isUniqueViolation(error) || db !== this.prisma) throw error;
      const winner = await find();
      if (!winner) throw error;
      return winner.id;
    }
  }

  /** Ends the current search (with an optional outcome) and starts a new one. */
  async start(userId: string, body: StartJobSearchDto): Promise<JobSearch> {
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const ending = await tx.jobSearches.findFirst({
          where: { userId, endedAt: null },
          select: { id: true },
        });
        if (ending) {
          // Applications without a search are shown as the current one's: they
          // stay with it, instead of following into the new search.
          await this.attachUnassigned(tx, userId, ending.id);
          await tx.jobSearches.updateMany({
            where: { id: ending.id, endedAt: null },
            data: { endedAt: new Date(), outcome: body.outcome ?? null },
          });
        }
        return tx.jobSearches.create({
          data: { userId, name: body.name ?? '' },
          include: withCount,
        });
      });
      return toJobSearch(row);
    } catch (error) {
      // Another "start" won the race (e.g. a double click).
      if (isUniqueViolation(error)) {
        throw new ConflictException('A new job search was just started');
      }
      throw error;
    }
  }

  async update(
    userId: string,
    id: string,
    body: UpdateJobSearchDto,
  ): Promise<JobSearch> {
    const search = await this.findOwned(userId, id);
    // A running search has no outcome yet (null, to clear one, is fine).
    if (body.outcome != null && search.endedAt === null) {
      throw new BadRequestException(
        'Only an ended job search has an outcome; start a new search to end this one',
      );
    }
    const row = await this.prisma.jobSearches.update({
      where: { id },
      data: {
        // Null counts as not sent (name can't be null); null outcome clears it.
        ...(body.name != null && { name: body.name }),
        ...(body.outcome !== undefined && { outcome: body.outcome }),
      },
      include: withCount,
    });
    return toJobSearch(row);
  }

  /**
   * Puts the user's applications that have no search into `jobSearchId`. They
   * come from an older API version during a deploy (or a deleted search); the
   * "current" list shows them, but no search counts them.
   */
  private async attachUnassigned(
    db: Db,
    userId: string,
    jobSearchId: string,
  ): Promise<void> {
    await db.applications.updateMany({
      where: { jobSearchId: null, userApplications: { some: { userId } } },
      data: { jobSearchId },
    });
  }

  /** 404s unless the search exists and is the user's. */
  async assertOwned(
    userId: string,
    id: string,
    db: Db = this.prisma,
  ): Promise<void> {
    await this.findOwned(userId, id, db);
  }

  private async findOwned(
    userId: string,
    id: string,
    db: Db = this.prisma,
  ): Promise<{ endedAt: Date | null }> {
    const found = await db.jobSearches.findFirst({
      where: { id, userId },
      select: { endedAt: true },
    });
    if (!found) {
      throw new NotFoundException(`Job search with ID ${id} not found`);
    }
    return found;
  }
}
