import { describe, expect, it } from 'vitest';
import { reachedStatus } from './reached-status';

describe('reachedStatus', () => {
  it('is the current stage when not rejected', () => {
    expect(reachedStatus('PENDING', [{ toStatus: 'PENDING' }], 0)).toBe(
      'PENDING',
    );
    expect(reachedStatus('INTERVIEW', [], 0)).toBe('INTERVIEW');
    expect(reachedStatus('OFFERED', [], 0)).toBe('OFFERED');
  });

  it('forgets a stage the application was moved back from', () => {
    const history = [
      { toStatus: 'PENDING' as const },
      { fromStatus: 'PENDING' as const, toStatus: 'INTERVIEW' as const },
      { fromStatus: 'INTERVIEW' as const, toStatus: 'PENDING' as const },
    ];
    expect(reachedStatus('PENDING', history, 0)).toBe('PENDING');
  });

  it('is the stage a rejection came from', () => {
    const history = [
      { toStatus: 'PENDING' as const },
      { toStatus: 'INTERVIEW' as const },
      { toStatus: 'REJECTED' as const },
    ];
    expect(reachedStatus('REJECTED', history, 0)).toBe('INTERVIEW');
    expect(
      reachedStatus(
        'REJECTED',
        [
          { toStatus: 'PENDING' },
          { fromStatus: 'PENDING', toStatus: 'OFFERED' },
          { fromStatus: 'OFFERED', toStatus: 'REJECTED' },
        ],
        0,
      ),
    ).toBe('OFFERED');
  });

  it('ignores an Offered set by mistake and moved back before the rejection', () => {
    expect(
      reachedStatus(
        'REJECTED',
        [
          { toStatus: 'PENDING' },
          { fromStatus: 'PENDING', toStatus: 'OFFERED' },
          { fromStatus: 'OFFERED', toStatus: 'PENDING' },
          { fromStatus: 'PENDING', toStatus: 'REJECTED' },
        ],
        0,
      ),
    ).toBe('PENDING');
  });

  it('uses the latest rejection', () => {
    expect(
      reachedStatus(
        'REJECTED',
        [
          { fromStatus: 'PENDING', toStatus: 'REJECTED' },
          { fromStatus: 'REJECTED', toStatus: 'INTERVIEW' },
          { fromStatus: 'INTERVIEW', toStatus: 'REJECTED' },
        ],
        0,
      ),
    ).toBe('INTERVIEW');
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

  it('uses the last stage when the rejection predates the history', () => {
    expect(reachedStatus('REJECTED', [{ toStatus: 'OFFERED' }], 0)).toBe(
      'OFFERED',
    );
    expect(reachedStatus('REJECTED', [], 0)).toBe('PENDING');
  });

  it('is Applied for a rejection straight after applying', () => {
    expect(reachedStatus('REJECTED', [{ toStatus: 'REJECTED' }], 0)).toBe(
      'PENDING',
    );
  });
});
