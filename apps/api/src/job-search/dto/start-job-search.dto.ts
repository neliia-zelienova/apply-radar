import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { JobSearchOutcome } from 'src/generated/prisma/enums';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Starts a new job search; the current one ends. */
export class StartJobSearchDto {
  @ApiProperty({
    description: 'Optional label for the new search',
    example: 'Front-end roles',
    required: false,
  })
  @IsString()
  @IsOptional()
  @MaxLength(100)
  @Transform(trim)
  name?: string;

  @ApiProperty({
    description: 'How the current (ending) search went',
    enum: JobSearchOutcome,
    required: false,
  })
  @IsEnum(JobSearchOutcome)
  @IsOptional()
  outcome?: JobSearchOutcome;
}
