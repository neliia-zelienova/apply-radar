import {
  Controller,
  Delete,
  Get,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Response } from 'express';
import { AgentAuthGuard, type AgentRequest } from './agent-auth.guard';
import { AgentThrottlerGuard } from './agent-throttler.guard';
import { McpToolsService } from './mcp-tools.service';

/**
 * MCP endpoint for AI agents (Claude Code and others): POST /api/mcp with a
 * personal access token. Stateless with plain JSON responses (no sessions,
 * no streams): each request gets its own server, so it works behind Firebase
 * Hosting and on any Cloud Run instance.
 */
@Controller('mcp')
@UseGuards(AgentAuthGuard, AgentThrottlerGuard)
export class McpController {
  constructor(private readonly tools: McpToolsService) {}

  @Post()
  async handle(@Req() request: AgentRequest, @Res() response: Response) {
    const server = this.tools.createServer(request.agent!);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    response.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(request, response, request.body);
  }

  /** No server-initiated streams (GET) or sessions to end (DELETE) in stateless mode. */
  @Get()
  get(@Res() response: Response) {
    this.notAllowed(response);
  }

  @Delete()
  delete(@Res() response: Response) {
    this.notAllowed(response);
  }

  private notAllowed(response: Response) {
    response
      .status(405)
      .setHeader('Allow', 'POST')
      .json({
        jsonrpc: '2.0',
        error: {
          code: -32000,
          message: 'Method not allowed. Send MCP requests with POST.',
        },
        id: null,
      });
  }
}
