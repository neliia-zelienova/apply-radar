import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';

/** Requests per minute per visitor on the public share pages (per API instance). */
export const PUBLIC_SHARE_REQUESTS_PER_MINUTE = 60;
const WINDOW_MS = 60_000;
/** Visitors remembered at most; the oldest windows are dropped first. */
const MAX_TRACKED = 10_000;

/**
 * Rate limit for the public /r/ pages, per visitor. Requests come through
 * Firebase Hosting and Google's load balancer, so the visitor's address is
 * the first entry of X-Forwarded-For (it can be faked, so this only slows
 * down casual abuse; rendered pictures are cached anyway).
 */
@Injectable()
export class PublicRateLimitGuard implements CanActivate {
  private readonly windows = new Map<
    string,
    { start: number; count: number }
  >();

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
    const forwarded = request.headers['x-forwarded-for'];
    const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)
      ?.split(',')[0]
      ?.trim();
    return first || request.ip || 'unknown';
  }
}
