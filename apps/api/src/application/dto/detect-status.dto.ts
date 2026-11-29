import { ApiProperty } from '@nestjs/swagger';
import {
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsTimeZone,
  IsUrl,
  MaxLength,
} from 'class-validator';
import { Transform } from 'class-transformer';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/**
 * A message the extension read in the user's tab (selected text or an open
 * email), to check for news about an application.
 */
export class DetectStatusDto {
  @ApiProperty({
    description: 'URL of the page the message was read from',
    example: 'https://mail.google.com/mail/u/0/#inbox/abc',
  })
  @IsString()
  @MaxLength(2048)
  @IsUrl(
    { require_protocol: true, require_tld: false },
    { message: 'url must be a valid URL with protocol' },
  )
  @Transform(trim)
  url!: string;

  @ApiProperty({ description: 'Page title', required: false })
  @IsString()
  @IsOptional()
  @MaxLength(500)
  @Transform(trim)
  title?: string;

  @ApiProperty({ description: 'The message text' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(15000)
  text!: string;

  @ApiProperty({
    description: 'Who sent it, e.g. "Jane Doe <jane@acme.com>"',
    required: false,
  })
  @IsString()
  @IsOptional()
  @MaxLength(500)
  @Transform(trim)
  sender?: string;

  @ApiProperty({ description: 'Email subject', required: false })
  @IsString()
  @IsOptional()
  @MaxLength(500)
  @Transform(trim)
  subject?: string;

  @ApiProperty({
    description: 'Current time on the user’s device (ISO 8601)',
    example: '2026-11-29T13:03:00.000Z',
  })
  @IsISO8601()
  now!: string;

  @ApiProperty({
    description: 'The user’s IANA time zone, for dates like "next Tuesday"',
    example: 'Europe/Amsterdam',
  })
  @IsTimeZone()
  timeZone!: string;
}
