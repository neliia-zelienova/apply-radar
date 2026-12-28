import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { CurrentUser } from 'src/auth/current-user.decorator';
import { ApiTokensService } from './api-tokens.service';
import { CreateApiTokenDto } from './dto/create-api-token.dto';
import { ApiToken, CreatedApiToken } from './entities/api-token.entity';

/**
 * The signed-in user's tokens for AI agents. Only a web session (JWT) can
 * manage them: an agent's token can't list, create or revoke tokens.
 */
@Controller('users/me/tokens')
@UseGuards(JwtAuthGuard)
export class ApiTokensController {
  constructor(private readonly apiTokens: ApiTokensService) {}

  @Get()
  list(@CurrentUser() userId: string): Promise<ApiToken[]> {
    return this.apiTokens.list(userId);
  }

  /** The response is the only time the token itself is returned. */
  @Post()
  create(
    @CurrentUser() userId: string,
    @Body() body: CreateApiTokenDto,
  ): Promise<CreatedApiToken> {
    return this.apiTokens.create(userId, body);
  }

  @Delete(':id')
  @HttpCode(200)
  revoke(
    @CurrentUser() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ id: string }> {
    return this.apiTokens.revoke(userId, id);
  }
}
