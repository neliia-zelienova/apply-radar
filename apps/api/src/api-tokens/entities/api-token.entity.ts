import { ApiProperty } from '@nestjs/swagger';
import { ApiTokenScope } from 'src/generated/prisma/enums';

/** A personal access token as listed in the web app (never the token itself). */
export class ApiToken {
  @ApiProperty({ example: '123e4567-e89b-12d3-a456-426614174000' })
  id: string;

  @ApiProperty({ example: 'Claude Code on my laptop' })
  name: string;

  @ApiProperty({ enum: ApiTokenScope })
  scope: ApiTokenScope;

  @ApiProperty({
    description: 'First characters of the token, to tell tokens apart',
    example: 'blp_3fK9',
  })
  prefix: string;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty({
    description: 'Roughly when an agent last used it (to within minutes)',
    nullable: true,
    type: Date,
  })
  lastUsedAt: Date | null;

  @ApiProperty({
    description: 'When it stops working; null when it never expires',
    nullable: true,
    type: Date,
  })
  expiresAt: Date | null;
}

/** Returned once, when the token is created: the only time the token is shown. */
export class CreatedApiToken extends ApiToken {
  @ApiProperty({ example: 'blp_3fK9…' })
  token: string;
}
