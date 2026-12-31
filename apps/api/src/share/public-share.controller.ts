import { Controller, Get, Param, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { ApiExcludeController } from '@nestjs/swagger';
import { PublicRateLimitGuard } from './public-rate-limit.guard';
import { ShareRenderer } from './share-renderer.service';
import { ShareService } from './share.service';
import {
  IMAGE_HEADERS,
  notFoundPageHtml,
  PAGE_HEADERS,
  sharePageHtml,
} from './share-page';

/** Paths served outside the /api prefix (see app.setup.ts). */
export const PUBLIC_SHARE_PATHS = ['r/:code', 'r/:code/image.png'] as const;

/**
 * The public side of a share link, at /r/<code> on the web app's host
 * (Firebase Hosting forwards /r/** here). Not under /api: robots.txt keeps
 * crawlers out of /api/, and the link preview bots obey it.
 */
@ApiExcludeController()
@Controller('r')
@UseGuards(PublicRateLimitGuard)
export class PublicShareController {
  constructor(
    private readonly shares: ShareService,
    private readonly renderer: ShareRenderer,
  ) {}

  @Get(':code')
  async page(@Param('code') code: string, @Res() response: Response) {
    const base = this.shares.publicBaseUrl();
    const snapshot = await this.shares.findPublic(code);
    if (!snapshot) {
      response
        .status(404)
        .set(PAGE_HEADERS)
        .send(notFoundPageHtml(`${base}/`));
      return;
    }
    const url = `${base}/r/${code}`;
    response
      .status(200)
      .set(PAGE_HEADERS)
      .send(
        sharePageHtml(snapshot, {
          url,
          imageUrl: `${url}/image.png`,
          homeUrl: `${base}/`,
        }),
      );
  }

  @Get(':code/image.png')
  async image(@Param('code') code: string, @Res() response: Response) {
    const snapshot = await this.shares.findPublic(code);
    if (!snapshot) {
      response
        .status(404)
        .set({ ...PAGE_HEADERS, 'Cache-Control': 'no-store' })
        .send(notFoundPageHtml(`${this.shares.publicBaseUrl()}/`));
      return;
    }
    const png = this.renderer.cachedPng(code, snapshot, {
      format: 'link',
      theme: snapshot.theme,
      siteLabel: this.shares.siteLabel(),
    });
    response.status(200).set(IMAGE_HEADERS).send(png);
  }
}
