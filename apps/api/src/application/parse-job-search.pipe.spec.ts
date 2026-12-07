import { describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { ParseJobSearchPipe } from './parse-job-search.pipe';

describe('ParseJobSearchPipe', () => {
  const pipe = new ParseJobSearchPipe();

  it('defaults to the current search', () => {
    expect(pipe.transform(undefined)).toBe('current');
    expect(pipe.transform('')).toBe('current');
  });

  it('accepts "current", "all" and an id', () => {
    const id = '3c2b1a09-8f7e-4d6c-9b5a-4f3e2d1c0b9a';
    expect(pipe.transform('current')).toBe('current');
    expect(pipe.transform('all')).toBe('all');
    expect(pipe.transform(id)).toBe(id);
  });

  it('rejects anything else', () => {
    expect(() => pipe.transform('latest')).toThrow(BadRequestException);
  });
});
