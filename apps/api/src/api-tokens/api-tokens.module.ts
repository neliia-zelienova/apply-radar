import { Module } from '@nestjs/common';
import { ApiTokensService } from './api-tokens.service';
import { ApiTokensController } from './api-tokens.controller';

@Module({
  controllers: [ApiTokensController],
  providers: [ApiTokensService],
  // The MCP endpoint authenticates agents with these tokens.
  exports: [ApiTokensService],
})
export class ApiTokensModule {}
