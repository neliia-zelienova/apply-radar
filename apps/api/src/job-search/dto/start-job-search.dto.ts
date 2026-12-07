import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsString, MaxLength, ValidateIf } from 'class-validator';
import { Transform } from 'class-transformer';
import { JobSearchOutcome } from 'src/generated/prisma/enums';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// Like @IsOptional(), but null is validated (and rejected) instead of skipped.
const unlessMissing = () => ValidateIf((_, value) => value !== undefined);

/** Starts a new job search; the current one ends. */
export class StartJobSearchDto {
  @ApiProperty({
    description: 'Optional label for the new search',
    example: 'Front-end roles',
    required: false,
  })
  @unlessMissing()
  @MaxLength(100)
  // Last, because decorators register bottom-up: "must be a string" comes first.
  @IsString()
  @Transform(trim)
  name?: string;

  @ApiProperty({
    description: 'How the current (ending) search went',
    enum: JobSearchOutcome,
    required: false,
  })
  @IsEnum(JobSearchOutcome)
  @unlessMissing()
  outcome?: JobSearchOutcome;
}
