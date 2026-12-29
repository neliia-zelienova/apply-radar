import { describe, expect, it } from 'vitest';
import { reachedStatus } from './reached-status';

describe('reachedStatus', () => {
  it('is the current stage when nothing went further', () => {
    expect(reachedStatus('PENDING', [{ toStatus: 'PENDING' }], 0)).toBe(
      'PENDING',
    );
    expect(reachedStatus('INTERVIEW', [], 0)).toBe('INTERVIEW');
    expect(reachedStatus('OFFERED', [], 0)).toBe('OFFERED');
  });

  it('remembers the stage before a rejection', () => {
    const history = [
      { toStatus: 'PENDING' as const },
      { toStatus: 'INTERVIEW' as const },
      { toStatus: 'REJECTED' as const },
    ];
    expect(reachedStatus('REJECTED', history, 0)).toBe('INTERVIEW');
    expect(
      reachedStatus('REJECTED', [...history, { toStatus: 'OFFERED' }], 0),
    ).toBe('OFFERED');
  });

  it('counts saved interviews when the history has none (older data, imports)', () => {
    expect(reachedStatus('REJECTED', [{ toStatus: 'REJECTED' }], 2)).toBe(
      'INTERVIEW',
    );
    expect(reachedStatus('PENDING', [], 1)).toBe('INTERVIEW');
  });

  it('reads where a change came from (data older than the history)', () => {
    // Created before the history existed, then rejected from Interview.
    expect(
      reachedStatus(
        'REJECTED',
        [{ fromStatus: 'INTERVIEW', toStatus: 'REJECTED' }],
        0,
      ),
    ).toBe('INTERVIEW');
  });

  it('is Applied for a rejection straight after applying', () => {
    expect(reachedStatus('REJECTED', [{ toStatus: 'REJECTED' }], 0)).toBe(
      'PENDING',
    );
  });
});
