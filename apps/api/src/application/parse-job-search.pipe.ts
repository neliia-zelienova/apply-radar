import { BadRequestException, PipeTransform } from '@nestjs/common';
import { isUUID } from 'class-validator';

/**
 * `?jobSearch=` on the applications list: "current" (default, also when
 * absent), "all", or a job search id.
 */
export class ParseJobSearchPipe implements PipeTransform<
  string | undefined,
  string
> {
  transform(value: string | undefined): string {
    if (value === undefined || value === '') return 'current';
    if (value === 'current' || value === 'all' || isUUID(value)) return value;
    throw new BadRequestException(
      'jobSearch must be "current", "all" or a job search id',
    );
  }
}
