import { Injectable } from '@nestjs/common';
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

/** Rendered link previews kept in memory (a shared post can be fetched many times). */
const CACHE_SIZE = 100;

/** Turns the share card into a PNG. */
@Injectable()
export class ShareRenderer {
  private readonly cache = new Map<string, Buffer>();

  png(snapshot: ShareSnapshot, options: CardOptions): Buffer {
    const svg = renderCardSvg(snapshot, options);
    const resvg = new Resvg(svg, {
      font: {
        fontFiles: FONT_FILES,
        loadSystemFonts: false,
        defaultFontFamily: 'Roboto',
      },
    });
    return resvg.render().asPng();
  }

  /** Like png(), remembering the result under `key` (e.g. a share's code). */
  cachedPng(
    key: string,
    snapshot: ShareSnapshot,
    options: CardOptions,
  ): Buffer {
    const cacheKey = `${key}:${options.format}:${options.theme}:${options.siteLabel}`;
    const hit = this.cache.get(cacheKey);
    if (hit) {
      // Most recently used goes last.
      this.cache.delete(cacheKey);
      this.cache.set(cacheKey, hit);
      return hit;
    }
    const png = this.png(snapshot, options);
    this.cache.set(cacheKey, png);
    if (this.cache.size > CACHE_SIZE) {
      const oldest = this.cache.keys().next();
      if (!oldest.done) this.cache.delete(oldest.value);
    }
    return png;
  }
}
