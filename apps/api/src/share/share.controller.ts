import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { createHash } from 'node:crypto';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { CurrentUser } from 'src/auth/current-user.decorator';
import { ShareImageQueryDto, ShareOptionsDto } from './share.dto';
import { ShareRenderer } from './share-renderer.service';
import { ShareService, type ShareLink } from './share.service';

/** Pictures drawn per user per minute for previews (remembered ones are free). */
export const PREVIEW_RENDERS_PER_MINUTE = 30;
const WINDOW_MS = 60_000;
const MAX_TRACKED = 10_000;

/** The owner's side of sharing a job search's radar. */
@Controller('job-search/:id/share')
@UseGuards(JwtAuthGuard)
export class ShareController {
  private readonly renders = new Map<
    string,
    { start: number; count: number }
  >();

  constructor(
    private readonly shares: ShareService,
    private readonly renderer: ShareRenderer,
  ) {}

  /** Counts a fresh drawing for the user; too many in a minute: 429. */
  private takeRender(userId: string) {
    const now = Date.now();
    let window = this.renders.get(userId);
    if (!window || now - window.start >= WINDOW_MS) {
      this.renders.delete(userId);
      window = { start: now, count: 0 };
      this.renders.set(userId, window);
      if (this.renders.size > MAX_TRACKED) {
        const oldest = this.renders.keys().next();
        if (!oldest.done) this.renders.delete(oldest.value);
      }
    }
    if (++window.count > PREVIEW_RENDERS_PER_MINUTE) {
      throw new HttpException(
        'Too many pictures in a minute. Try again shortly.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  /** The newest working link, or null when the search isn't shared. */
  @Get()
  async current(
    @CurrentUser() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ share: ShareLink | null }> {
    return { share: await this.shares.current(userId, id) };
  }

  /** Shares the search (or returns its link, if nothing changed since). */
  @Post()
  share(
    @CurrentUser() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ShareOptionsDto,
  ): Promise<ShareLink> {
    return this.shares.share(userId, id, body);
  }

  /** Stops sharing: every link of the search stops working. */
  @Delete()
  @HttpCode(204)
  async stop(
    @CurrentUser() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.shares.stop(userId, id);
  }

  /** The picture from the search's current data, to preview or download (shares nothing). */
  @Get('image')
  async image(
    @CurrentUser() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ShareImageQueryDto,
    @Res() response: Response,
  ): Promise<void> {
    const snapshot = await this.shares.liveSnapshot(userId, id, query);
    // The same picture again (switching options back, reopening) is remembered.
    // asOf isn't drawn, and changes on every request.
    const drawn = createHash('sha256')
      .update(JSON.stringify({ ...snapshot, asOf: null }))
      .digest('base64url');
    const png = this.renderer.cachedPng(
      `live:${id}:${drawn}`,
      snapshot,
      {
        format: query.format,
        theme: query.theme,
        siteLabel: this.shares.siteLabel(),
      },
      () => this.takeRender(userId),
    );
    response
      .status(200)
      .set({
        'Content-Type': 'image/png',
        'Cache-Control': 'private, no-store',
      })
      .send(png);
  }
}
