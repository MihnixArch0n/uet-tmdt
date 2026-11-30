import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter } from '@/lib/ai/rateLimit';

describe('createRateLimiter (5 req/min sliding window)', () => {
  it('allows 5 requests within 60s and blocks the 6th with retryAfterSeconds', () => {
    let clock = 1_000_000;
    const limiter = createRateLimiter({
      limit: 5,
      windowMs: 60_000,
      now: () => clock,
    });

    for (let i = 0; i < 5; i++) {
      const decision = limiter.check('203.0.113.10');
      assert.equal(decision.allowed, true);
      assert.equal(decision.remaining, 4 - i);
      clock += 2_000; // advance 2s per request (total 10s elapsed)
    }

    const blocked = limiter.check('203.0.113.10');
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.remaining, 0);
    // First timestamp was at 1_000_000, current clock is 1_010_000 -> 50s remaining
    assert.equal(blocked.retryAfterSeconds, 50);
  });

  it('expires older requests after the 60s window passes', () => {
    let clock = 5_000_000;
    const limiter = createRateLimiter({
      limit: 5,
      windowMs: 60_000,
      now: () => clock,
    });

    for (let i = 0; i < 5; i++) {
      assert.equal(limiter.check('198.51.100.7').allowed, true);
    }
    assert.equal(limiter.check('198.51.100.7').allowed, false);

    // Advance past 60s window
    clock += 60_001;
    const afterExpiry = limiter.check('198.51.100.7');
    assert.equal(afterExpiry.allowed, true);
    assert.equal(afterExpiry.remaining, 4);
  });

  it('isolates rate-limit buckets per client IP', () => {
    const limiter = createRateLimiter({ limit: 5, windowMs: 60_000 });

    for (let i = 0; i < 5; i++) {
      assert.equal(limiter.check('192.0.2.1').allowed, true);
    }
    assert.equal(limiter.check('192.0.2.1').allowed, false);

    // Different IP still has full quota
    const otherIp = limiter.check('192.0.2.2');
    assert.equal(otherIp.allowed, true);
    assert.equal(otherIp.remaining, 4);
  });
});
