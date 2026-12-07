import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { CurrentUser } from 'src/auth/current-user.decorator';
import { JobSearchService } from './job-search.service';
import { JobSearch } from './entities/job-search.entity';
import { StartJobSearchDto } from './dto/start-job-search.dto';
import { UpdateJobSearchDto } from './dto/update-job-search.dto';

@Controller('job-search')
@UseGuards(JwtAuthGuard)
export class JobSearchController {
  constructor(private readonly jobSearchService: JobSearchService) {}

  /** The user's searches, newest first; the current one has `endedAt: null`. */
  @Get()
  findAll(@CurrentUser() userId: string): Promise<JobSearch[]> {
    return this.jobSearchService.findAll(userId);
  }

  /** Starts a new search; the current one ends (with the optional outcome). */
  @Post()
  start(
    @CurrentUser() userId: string,
    @Body() body: StartJobSearchDto,
  ): Promise<JobSearch> {
    return this.jobSearchService.start(userId, body);
  }

  @Patch(':id')
  update(
    @CurrentUser() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateJobSearchDto,
  ): Promise<JobSearch> {
    return this.jobSearchService.update(userId, id, body);
  }
}
