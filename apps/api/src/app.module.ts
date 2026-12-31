import { Module } from '@nestjs/common';
import { ApplicationModule } from './application/application.module';
import { InterviewModule } from './interview/interview.module';
import { CommonModule } from './common/common.module';
import { PrismaModule } from './prisma/prisma.module';
import { UsersModule } from './users/users.module';
import { AuthModule } from './auth/auth.module';
import { PagesModule } from './pages/pages.module';
import { JobSearchModule } from './job-search/job-search.module';
import { ApiTokensModule } from './api-tokens/api-tokens.module';
import { McpModule } from './mcp/mcp.module';
import { ShareModule } from './share/share.module';
import { ConfigModule } from '@nestjs/config';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),
    PrismaModule,
    CommonModule,
    ApplicationModule,
    InterviewModule,
    UsersModule,
    AuthModule,
    PagesModule,
    JobSearchModule,
    ApiTokensModule,
    McpModule,
    ShareModule,
  ],
})
export class AppModule {}
