import { Module } from '@nestjs/common';
import { ApplicationService } from './application.service';
import { ApplicationController } from './application.controller';
import { AiService } from './ai.service';
import { JobSearchModule } from 'src/job-search/job-search.module';

@Module({
  imports: [JobSearchModule],
  controllers: [ApplicationController],
  providers: [ApplicationService, AiService],
  // The MCP tools (agents) use the same services as the REST API.
  exports: [ApplicationService, AiService],
})
export class ApplicationModule {}
