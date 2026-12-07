import { Module } from '@nestjs/common';
import { JobSearchService } from './job-search.service';
import { JobSearchController } from './job-search.controller';

@Module({
  controllers: [JobSearchController],
  providers: [JobSearchService],
  // ApplicationService puts new applications in the current search.
  exports: [JobSearchService],
})
export class JobSearchModule {}
