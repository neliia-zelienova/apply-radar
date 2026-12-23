import { Module } from '@nestjs/common';
import { InterviewService } from './interview.service';
import { InterviewController } from './interview.controller';

@Module({
  controllers: [InterviewController],
  providers: [InterviewService],
  // The MCP tools (agents) use the same service as the REST API.
  exports: [InterviewService],
})
export class InterviewModule {}
