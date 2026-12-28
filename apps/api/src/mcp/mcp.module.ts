import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { ApiTokensModule } from 'src/api-tokens/api-tokens.module';
import { ApplicationModule } from 'src/application/application.module';
import { InterviewModule } from 'src/interview/interview.module';
import { JobSearchModule } from 'src/job-search/job-search.module';
import { McpController } from './mcp.controller';
import { McpToolsService } from './mcp-tools.service';
import { AgentAuthGuard } from './agent-auth.guard';
import { AgentThrottlerGuard } from './agent-throttler.guard';

/** Requests per minute per user on the MCP endpoint (per API instance). */
export const MCP_REQUESTS_PER_MINUTE = 120;

@Module({
  imports: [
    ApiTokensModule,
    ApplicationModule,
    InterviewModule,
    JobSearchModule,
    // Only the MCP controller uses the throttler guard; the rest of the API is unchanged.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: MCP_REQUESTS_PER_MINUTE }]),
  ],
  controllers: [McpController],
  providers: [McpToolsService, AgentAuthGuard, AgentThrottlerGuard],
})
export class McpModule {}
