import { OmitType, PartialType } from '@nestjs/mapped-types';
import { ApiProperty } from '@nestjs/swagger';
import { IsUUID, ValidateIf } from 'class-validator';
import { CreateApplicationDto } from './create-application.dto';

/** All create fields are optional on update; the id comes from the URL. */
export class UpdateApplicationDto extends PartialType(
  OmitType(CreateApplicationDto, ['id', 'jobSearchId'] as const),
) {
  // Declared again: PartialType adds @IsOptional(), which lets null through.
  @ApiProperty({
    description: 'Moves it to this job search (e.g. "Move to current search")',
    required: false,
  })
  @IsUUID()
  @ValidateIf((_, value) => value !== undefined)
  jobSearchId?: string;
}
