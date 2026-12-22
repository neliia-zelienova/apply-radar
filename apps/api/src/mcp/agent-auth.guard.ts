import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  ApiTokensService,
  TokenOwner,
} from 'src/api-tokens/api-tokens.service';

export type AgentRequest = Request & { agent?: TokenOwner };

/**
 * Requires a personal access token (`Authorization: Bearer blp_…`, created in
 * the web app) and puts its owner and scope on `request.agent`. Web-session
 * JWTs are not accepted here, and these tokens aren't accepted anywhere else.
 */
@Injectable()
export class AgentAuthGuard implements CanActivate {
  constructor(private readonly apiTokens: ApiTokensService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<AgentRequest>();
    const authorization = request.headers.authorization ?? '';
    const token = authorization.startsWith('Bearer ')
      ? authorization.slice('Bearer '.length).trim()
      : '';
    const owner = token ? await this.apiTokens.authenticate(token) : null;
    if (!owner) {
      // Tells MCP clients that a bearer token is needed.
      http
        .getResponse<Response>()
        .setHeader('WWW-Authenticate', 'Bearer realm="blipfer"');
      throw new UnauthorizedException(
        token
          ? 'This token is not valid (it may have been revoked). Create a new one in Blipfer.'
          : 'Missing token. Create one in Blipfer: account menu → AI agents.',
      );
    }
    request.agent = owner;
    return true;
  }
}
