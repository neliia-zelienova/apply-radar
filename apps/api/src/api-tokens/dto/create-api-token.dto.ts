import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiTokenScope } from 'src/generated/prisma/enums';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Creates a personal access token for an AI agent. */
export class CreateApiTokenDto {
  @ApiProperty({
    description: 'Label to recognise the token by',
    example: 'Claude Code on my laptop',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  @Transform(trim)
  name: string;

  @ApiProperty({
    description: 'READ: look only. WRITE: also add and change (never delete).',
    enum: ApiTokenScope,
  })
  @IsEnum(ApiTokenScope)
  scope: ApiTokenScope;
}
