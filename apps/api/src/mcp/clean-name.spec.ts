import { describe, expect, it } from 'vitest';
import { cleanName } from './mcp-tools.service';

describe('cleanName (company and position read from a page)', () => {
  it.each([
    ['Senior Engineer | Payments', 'Senior Engineer – Payments'],
    ['Backend Engineer [Remote]', 'Backend Engineer (Remote)'],
    ['Dev {Go} <Kubernetes>', 'Dev (Go) (Kubernetes)'],
    ['A\\B `quoted`', 'AB quoted'],
    ['  Acme   Inc. ', 'Acme Inc.'],
    ['Plain title', 'Plain title'],
  ])('%s -> %s', (input, expected) => {
    expect(cleanName(input)).toBe(expected);
    expect(cleanName(input)).toMatch(/^[^<>{}[\]\\|`]*$/);
  });
});
