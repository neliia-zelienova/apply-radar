import { ApiProperty } from '@nestjs/swagger';
import { JobSearchOutcome } from 'src/generated/prisma/enums';

/** A period of looking for a job, as returned by the API. */
export class JobSearch {
  @ApiProperty({ example: '123e4567-e89b-12d3-a456-426614174000' })
  id: string;

  @ApiProperty({ description: 'Optional label', example: 'Front-end roles' })
  name: string;

  @ApiProperty({ description: 'When the search started' })
  startedAt: Date;

  @ApiProperty({
    description: 'When it ended; null for the current search',
    nullable: true,
    type: Date,
  })
  endedAt: Date | null;

  @ApiProperty({
    description: 'How it ended (set when the next search starts)',
    enum: JobSearchOutcome,
    nullable: true,
  })
  outcome: JobSearchOutcome | null;

  @ApiProperty({ description: 'Applications in this search (incl. archived)' })
  applicationCount: number;
}
