import { Injectable, Logger } from '@nestjs/common';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { renderCardSvg, type CardOptions } from './share-card';
import type { ShareSnapshot } from './share-snapshot';

/**
 * The font files, next to this file in src/ and copied to dist/ by the Nest
 * CLI (nest-cli.json assets). The API's Docker image has no system fonts, so
 * only these are used, everywhere: the picture looks the same on every machine.
 */
export const FONT_FILES = [
  join(__dirname, 'fonts', 'Roboto_400Regular.ttf'),
  join(__dirname, 'fonts', 'Roboto_700Bold.ttf'),
];

/**
 * Rendered pictures kept in memory: public links (a shared post can be
 * fetched many times) and owners' previews (switching options back and forth).
 */
const CACHE_SIZE = 200;

/** Turns the share card into a PNG. */
@Injectable()
export class ShareRenderer {
  private readonly cache = new Map<string, Buffer>();
  private readonly logger = new Logger(ShareRenderer.name);

  png(snapshot: ShareSnapshot, options: CardOptions): Buffer {
    try {
      const svg = renderCardSvg(snapshot, options);
      const resvg = new Resvg(svg, {
        font: {
          fontFiles: FONT_FILES,
          loadSystemFonts: false,
          defaultFontFamily: 'Roboto',
        },
      });
      return resvg.render().asPng();
    } catch (error) {
      // Text is cleaned before it gets here (cleanText), so this is a bug.
      this.logger.error(`Couldn't draw a share picture: ${String(error)}`);
      throw error;
    }
  }

  /**
   * Like png(), remembering the result under `key` (e.g. a share's code).
   * `beforeRender` runs only when it isn't remembered (e.g. a rate limit
   * that throws); failures are never remembered.
   */
  cachedPng(
    key: string,
    snapshot: ShareSnapshot,
    options: CardOptions,
    beforeRender?: () => void,
  ): Buffer {
    const cacheKey = `${key}:${options.format}:${options.theme}:${options.siteLabel}`;
    const hit = this.cache.get(cacheKey);
    if (hit) {
      // Most recently used goes last.
      this.cache.delete(cacheKey);
      this.cache.set(cacheKey, hit);
      return hit;
    }
    beforeRender?.();
    const png = this.png(snapshot, options);
    this.cache.set(cacheKey, png);
    if (this.cache.size > CACHE_SIZE) {
      const oldest = this.cache.keys().next();
      if (!oldest.done) this.cache.delete(oldest.value);
    }
    return png;
  }
}
