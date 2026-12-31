import {
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { PrismaService } from 'src/prisma/prisma.service';
import type { Prisma } from 'src/generated/prisma/client';
import { JobSearchService } from 'src/job-search/job-search.service';
import {
  buildSnapshot,
  parseSnapshot,
  postText,
  snapshotFingerprint,
  type ShareOptions,
  type ShareSnapshot,
} from './share-snapshot';

/** A share link as the owner sees it. */
export interface ShareLink {
  code: string;
  /** The public page, e.g. https://blipfer.web.app/r/<code>. */
  url: string;
  /** Its link preview picture. */
  imageUrl: string;
  createdAt: Date;
  /** Suggested post text. */
  text: string;
  theme: ShareSnapshot['theme'];
  displayName: string | null;
  offerCompany: string | null;
  /** True when an unchanged search reused its latest link. */
  reused: boolean;
  /**
   * False when the search changed since the link was made (an application
   * added, moved, ...): sharing again makes a new link with a fresh picture.
   */
  upToDate: boolean;
}

/** 128 random bits; base64url gives exactly 22 characters. */
const newCode = () => randomBytes(16).toString('base64url');
const CODE_PATTERN = /^[A-Za-z0-9_-]{22}$/;

/**
 * Public links to a picture of a job search's radar. The picture is made from
 * a snapshot stored with the link (see share-snapshot.ts for what it holds),
 * never from live data, so a link shows exactly what was shared.
 */
@Injectable()
export class ShareService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobSearches: JobSearchService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Where the public pages live (the web app's address; Firebase Hosting
   * forwards /r/** here). Link previews need absolute URLs, and the API is
   * reached under several hosts, so it's configured, not taken from requests.
   */
  publicBaseUrl(): string {
    const configured = (this.config.get<string>('PUBLIC_WEB_URL') ?? '')
      .trim()
      .replace(/\/+$/, '');
    if (configured) return configured;
    if (this.config.get<string>('NODE_ENV') === 'production') {
      throw new ServiceUnavailableException(
        'Sharing is not set up on this server (PUBLIC_WEB_URL)',
      );
    }
    // Local development: the API serves /r/ itself.
    return `http://localhost:${this.config.get<string>('PORT') ?? 3010}`;
  }

  /** The host shown on the picture, e.g. "blipfer.web.app". */
  siteLabel(): string {
    try {
      return new URL(this.publicBaseUrl()).host;
    } catch {
      // Not configured yet: downloads still work; only public links need it.
      return 'blipfer.web.app';
    }
  }

  /** The search's live data as a snapshot (for previews and downloads; not stored). */
  async liveSnapshot(
    userId: string,
    jobSearchId: string,
    options: ShareOptions,
  ): Promise<ShareSnapshot> {
    const { snapshot } = await this.load(userId, jobSearchId, options);
    return snapshot;
  }

  /** The newest link that still works, or null. */
  async current(
    userId: string,
    jobSearchId: string,
  ): Promise<ShareLink | null> {
    await this.jobSearches.assertOwned(userId, jobSearchId);
    const row = await this.latestActive(jobSearchId);
    if (!row) return null;
    const shared = parseSnapshot(row.snapshot);
    // Would sharing again with the same choices give the same picture?
    const { fingerprint } = await this.load(userId, jobSearchId, {
      theme: shared?.theme ?? 'light',
      displayName: shared?.displayName,
      showOfferCompany: !!shared?.offerCompany,
    });
    return this.toLink(row, {
      reused: true,
      upToDate: fingerprint === row.fingerprint,
    });
  }

  /**
   * Shares the search: reuses the newest working link when nothing it was made
   * from changed, otherwise makes a new link with a fresh snapshot. Older
   * links keep working (they may be in posts) until the user stops sharing.
   */
  async share(
    userId: string,
    jobSearchId: string,
    options: ShareOptions,
  ): Promise<ShareLink> {
    // Fails before anything is stored if sharing isn't configured.
    this.publicBaseUrl();
    const { snapshot, fingerprint } = await this.load(
      userId,
      jobSearchId,
      options,
    );
    // One share at a time per search, so a double click makes one link, not two.
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`share:${jobSearchId}`}))`;
      const latest = await tx.jobSearchShares.findFirst({
        where: { jobSearchId, revokedAt: null },
        orderBy: { createdAt: 'desc' },
      });
      if (latest && latest.fingerprint === fingerprint) {
        return this.toLink(latest, { reused: true, upToDate: true });
      }
      const row = await tx.jobSearchShares.create({
        data: {
          jobSearchId,
          code: newCode(),
          fingerprint,
          snapshot: snapshot as unknown as Prisma.InputJsonValue,
        },
      });
      return this.toLink(row, { reused: false, upToDate: true });
    });
  }

  /** Stops every link of the search; they show "not found" from now on. */
  async stop(userId: string, jobSearchId: string): Promise<void> {
    await this.jobSearches.assertOwned(userId, jobSearchId);
    await this.prisma.jobSearchShares.updateMany({
      where: { jobSearchId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** A working link's snapshot, for the public page; null for unknown or stopped codes. */
  async findPublic(code: string): Promise<ShareSnapshot | null> {
    if (!CODE_PATTERN.test(code)) return null;
    const row = await this.prisma.jobSearchShares.findFirst({
      where: { code, revokedAt: null },
      select: { snapshot: true },
    });
    return row ? parseSnapshot(row.snapshot) : null;
  }

  private latestActive(jobSearchId: string) {
    return this.prisma.jobSearchShares.findFirst({
      where: { jobSearchId, revokedAt: null },
      orderBy: { createdAt: 'desc' },
    });
  }

  private toLink(
    row: { code: string; createdAt: Date; snapshot: unknown },
    state: { reused: boolean; upToDate: boolean },
  ): ShareLink {
    const base = this.publicBaseUrl();
    const snapshot = parseSnapshot(row.snapshot);
    return {
      code: row.code,
      url: `${base}/r/${row.code}`,
      imageUrl: `${base}/r/${row.code}/image.png`,
      createdAt: row.createdAt,
      text: snapshot ? postText(snapshot) : '',
      theme: snapshot?.theme ?? 'light',
      displayName: snapshot?.displayName ?? null,
      offerCompany: snapshot?.offerCompany ?? null,
      ...state,
    };
  }

  /** Reads only what the snapshot needs (no positions, links, notes or interviews). */
  private async load(
    userId: string,
    jobSearchId: string,
    options: ShareOptions,
  ) {
    const search = await this.prisma.jobSearches.findFirst({
      where: { id: jobSearchId, userId },
      select: { startedAt: true, endedAt: true, outcome: true },
    });
    if (!search) {
      throw new NotFoundException(
        `Job search with ID ${jobSearchId} not found`,
      );
    }
    const rows = await this.prisma.applications.findMany({
      where: {
        userApplications: { some: { userId } },
        // Applications without a search are shown as the current one's.
        OR: [
          { jobSearchId },
          ...(search.endedAt === null ? [{ jobSearchId: null }] : []),
        ],
      },
      select: {
        id: true,
        name: true,
        status: true,
        createdAt: true,
        archived: true,
        statusChanges: {
          select: { fromStatus: true, toStatus: true, changedAt: true },
          // Oldest first: the stage reads the latest rejection.
          orderBy: { changedAt: 'asc' },
        },
        _count: { select: { interviews: true } },
      },
    });
    const apps = rows.map(({ _count, ...app }) => ({
      ...app,
      interviewCount: _count.interviews,
    }));
    const snapshot = buildSnapshot(search, apps, options, new Date());
    return {
      snapshot,
      fingerprint: snapshotFingerprint(search, apps, snapshot),
    };
  }
}
