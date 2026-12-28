import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { CurrentUser } from 'src/auth/current-user.decorator';
import { ShareImageQueryDto, ShareOptionsDto } from './share.dto';
import { ShareRenderer } from './share-renderer.service';
import { ShareService, type ShareLink } from './share.service';

/** The owner's side of sharing a job search's radar. */
@Controller('job-search/:id/share')
@UseGuards(JwtAuthGuard)
export class ShareController {
  constructor(
    private readonly shares: ShareService,
    private readonly renderer: ShareRenderer,
  ) {}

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
    const png = this.renderer.png(snapshot, {
      format: query.format,
      theme: query.theme,
      siteLabel: this.shares.siteLabel(),
    });
    response
      .status(200)
      .set({
        'Content-Type': 'image/png',
        'Cache-Control': 'private, no-store',
      })
      .send(png);
  }
}
