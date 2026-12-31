import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { CARD_FORMATS, type CardFormat } from './share-card';
import {
  DISPLAY_NAME_MAX,
  SHARE_THEMES,
  type ShareTheme,
} from './share-snapshot';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Query strings carry booleans as text. */
const toBoolean = ({ value }: { value: unknown }) =>
  value === 'true' || value === '1'
    ? true
    : value === 'false' || value === '0'
      ? false
      : value;

/** What the user chose to show on the picture. */
export class ShareOptionsDto {
  @ApiProperty({ enum: SHARE_THEMES, default: 'light', required: false })
  @IsIn(SHARE_THEMES)
  @IsOptional()
  theme: ShareTheme = 'light';

  @ApiProperty({
    description: 'Shown as "<name>\'s job search"; nothing when left out',
    example: 'Alex',
    required: false,
  })
  @IsString()
  @IsOptional()
  @MaxLength(DISPLAY_NAME_MAX)
  @Transform(trim)
  displayName?: string;

  @ApiProperty({
    description: "Name the company of the search's (latest) offer",
    default: false,
    required: false,
  })
  @IsBoolean()
  @IsOptional()
  @Transform(toBoolean)
  showOfferCompany?: boolean;
}

/** A picture to download or preview (not shared): the options plus a format. */
export class ShareImageQueryDto extends ShareOptionsDto {
  @ApiProperty({ enum: CARD_FORMATS, default: 'square', required: false })
  @IsIn(CARD_FORMATS)
  @IsOptional()
  format: CardFormat = 'square';
}
