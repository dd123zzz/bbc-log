import { describe, expect, it } from 'vitest';
import { makeUsageCtx } from './useUsage.ts';

describe('makeUsageCtx', () => {
  it('dates by the clock at call time, in Los Angeles', () => {
    // 2026-12-05 07:59 UTC is still Dec 4 in LA; 08:01 UTC is Dec 5.
    expect(makeUsageCtx('u', new Date('2026-12-05T07:59:00Z')).today).toBe('2026-12-04');
    expect(makeUsageCtx('u', new Date('2026-12-05T08:01:00Z')).today).toBe('2026-12-05');
    expect(makeUsageCtx('u', new Date('2026-12-31T23:30:00-08:00')).today).toBe('2026-12-31');
  });
});
