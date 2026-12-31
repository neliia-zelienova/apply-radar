import { Module } from '@nestjs/common';
import { JobSearchModule } from 'src/job-search/job-search.module';
import { ShareController } from './share.controller';
import { PublicShareController } from './public-share.controller';
import { ShareService } from './share.service';
import { ShareRenderer } from './share-renderer.service';
import { PublicRateLimitGuard } from './public-rate-limit.guard';

/** Sharing a job search's radar as a picture and a public link. */
@Module({
  imports: [JobSearchModule],
  controllers: [ShareController, PublicShareController],
  providers: [ShareService, ShareRenderer, PublicRateLimitGuard],
})
export class ShareModule {}
