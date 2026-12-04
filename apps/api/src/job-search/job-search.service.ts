import {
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
    await this.currentId(userId);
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
        await tx.jobSearches.updateMany({
          where: { userId, endedAt: null },
          data: { endedAt: new Date(), outcome: body.outcome ?? null },
        });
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
    await this.assertOwned(userId, id);
    const row = await this.prisma.jobSearches.update({
      where: { id },
      data: {
        ...(body.name !== undefined && { name: body.name }),
        ...(body.outcome !== undefined && { outcome: body.outcome }),
      },
      include: withCount,
    });
    return toJobSearch(row);
  }

  /** 404s unless the search exists and is the user's. */
  async assertOwned(
    userId: string,
    id: string,
    db: Db = this.prisma,
  ): Promise<void> {
    const found = await db.jobSearches.findFirst({
      where: { id, userId },
      select: { id: true },
    });
    if (!found) {
      throw new NotFoundException(`Job search with ID ${id} not found`);
    }
  }
}
