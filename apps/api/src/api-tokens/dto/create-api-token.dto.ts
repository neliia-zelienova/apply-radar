import { ApiProperty } from '@nestjs/swagger';
import {
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiTokenScope } from 'src/generated/prisma/enums';

/** How long a token can last, in days. */
export const TOKEN_LIFETIMES_DAYS = [7, 30, 90, 365] as const;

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

  @ApiProperty({
    description:
      'Days until the token stops working. Leave out (or null) for no expiry.',
    enum: TOKEN_LIFETIMES_DAYS,
    required: false,
    nullable: true,
    example: 90,
  })
  @IsOptional()
  @IsIn(TOKEN_LIFETIMES_DAYS, {
    message: `expiresInDays must be one of ${TOKEN_LIFETIMES_DAYS.join(', ')}, or left out for no expiry`,
  })
  expiresInDays?: (typeof TOKEN_LIFETIMES_DAYS)[number] | null;
}
