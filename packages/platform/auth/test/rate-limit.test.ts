import { describe, expect, it } from 'vitest';
import { createFailureLimiter } from '../src/phrase/rate-limit';

describe('failure limiter', () => {
  it('blocks after max failures within the window and unblocks after it', () => {
    const limiter = createFailureLimiter(2, 1000);
    limiter.fail('a', 0);
    expect(limiter.isBlocked('a', 10)).toBe(false);
    limiter.fail('a', 10);
    expect(limiter.isBlocked('a', 20)).toBe(true);
    expect(limiter.isBlocked('b', 20)).toBe(false);
    expect(limiter.isBlocked('a', 1010)).toBe(false);
  });
  it('reset clears a key', () => {
    const limiter = createFailureLimiter(1, 1000);
    limiter.fail('a', 0);
    limiter.reset('a');
    expect(limiter.isBlocked('a', 1)).toBe(false);
  });
  it('prunes keys that are never queried again once their failures expire', () => {
    const limiter = createFailureLimiter(5, 1000);
    for (let i = 0; i < 100; i++) limiter.fail(`ip-${i}`, 0);
    expect(limiter.size()).toBe(100);
    limiter.fail('late', 2000);
    expect(limiter.size()).toBe(1);
  });
});
