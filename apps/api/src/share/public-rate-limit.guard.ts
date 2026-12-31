import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

/** Requests per minute per visitor on the public share pages (per API instance). */
export const PUBLIC_SHARE_REQUESTS_PER_MINUTE = 60;
const WINDOW_MS = 60_000;
/** Visitors remembered at most; the oldest windows are dropped first. */
const MAX_TRACKED = 10_000;

/**
 * Which X-Forwarded-For entry is the visitor. Each proxy appends the address
 * it got the request from, so the visitor's own entry sits a fixed number of
 * places from the end; anything before it can be made up by the client.
 *
 * TRUSTED_PROXY_HOPS: how many proxies append (the visitor is that many
 * places from the end; e.g. 2 for Firebase Hosting in front of Cloud Run,
 * to be confirmed in a request log). Unset or 0: the first entry, which a
 * client can fake.
 */
export const visitorAddress = (
  forwarded: string | string[] | undefined,
  hops: number,
): string | undefined => {
  const entries = (Array.isArray(forwarded) ? forwarded.join(',') : forwarded)
    ?.split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (!entries?.length) return undefined;
  // Fewer entries than proxies: not through the expected chain; the first is all there is.
  return hops > 0 && entries.length >= hops
    ? entries[entries.length - hops]
    : entries[0];
};

/**
 * Rate limit for the public /r/ pages, per visitor (per API instance), by the
 * X-Forwarded-For entry chosen with TRUSTED_PROXY_HOPS (see visitorAddress).
 * Rendered pictures are cached, so this mostly keeps page scrapers in check.
 */
@Injectable()
export class PublicRateLimitGuard implements CanActivate {
  private readonly windows = new Map<
    string,
    { start: number; count: number }
  >();
  private readonly hops: number;

  constructor(config: ConfigService) {
    const hops = Number(config.get<string>('TRUSTED_PROXY_HOPS') ?? 0);
    this.hops = Number.isInteger(hops) && hops > 0 ? hops : 0;
  }

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const key = this.visitor(request);
    const now = Date.now();
    let window = this.windows.get(key);
    if (!window || now - window.start >= WINDOW_MS) {
      this.windows.delete(key);
      window = { start: now, count: 0 };
      this.windows.set(key, window);
      if (this.windows.size > MAX_TRACKED) {
        const oldest = this.windows.keys().next();
        if (!oldest.done) this.windows.delete(oldest.value);
      }
    }
    window.count++;
    if (window.count > PUBLIC_SHARE_REQUESTS_PER_MINUTE) {
      throw new HttpException(
        'Too many requests',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return true;
  }

  private visitor(request: Request): string {
    return (
      visitorAddress(request.headers['x-forwarded-for'], this.hops) ||
      request.ip ||
      'unknown'
    );
  }
}
