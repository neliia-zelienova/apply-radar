import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { AgentRequest } from './agent-auth.guard';

/**
 * Rate limit per user (not per IP: agents of one user may run from several
 * machines, and requests reach Cloud Run through Firebase Hosting).
 * Runs after AgentAuthGuard, which sets `request.agent`.
 */
@Injectable()
export class AgentThrottlerGuard extends ThrottlerGuard {
  protected getTracker(request: Record<string, unknown>): Promise<string> {
    const agent = (request as unknown as AgentRequest).agent;
    return Promise.resolve(agent ? `user:${agent.userId}` : 'anonymous');
  }
}
