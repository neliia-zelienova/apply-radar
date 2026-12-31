import { describe, expect, it } from 'vitest';
import { visitorAddress } from './public-rate-limit.guard';

describe('visitorAddress', () => {
  it('takes the first entry when no proxies are configured', () => {
    expect(visitorAddress('203.0.113.9, 10.0.0.1', 0)).toBe('203.0.113.9');
  });

  it('takes the entry the configured proxies vouch for, ignoring made-up ones', () => {
    // The client sent "1.2.3.4"; Firebase added the visitor, Google its own hop.
    expect(visitorAddress('1.2.3.4, 203.0.113.9, 10.0.0.1', 2)).toBe(
      '203.0.113.9',
    );
    expect(visitorAddress(['1.2.3.4, 203.0.113.9', '10.0.0.1'], 2)).toBe(
      '203.0.113.9',
    );
  });

  it('falls back to the first entry when the chain is shorter', () => {
    expect(visitorAddress('203.0.113.9', 2)).toBe('203.0.113.9');
  });

  it('is undefined without the header', () => {
    expect(visitorAddress(undefined, 2)).toBeUndefined();
    expect(visitorAddress(' , ', 2)).toBeUndefined();
  });
});
