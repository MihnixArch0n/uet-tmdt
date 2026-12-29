import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter, extractClientIp } from '@/lib/ai/rateLimit';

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

  it('bounds memory when flooded with thousands of unique IP keys and preserves existing hot key at cap', () => {
    const limiter = createRateLimiter({ limit: 5, windowMs: 60_000, now: () => 1_000_000 });
    // Fill exactly to MAX_BUCKETS (5,000), hitting 10.0.0.0 once (now oldest)
    for (let i = 0; i < 5_000; i += 1) {
      const a = Math.floor(i / 256);
      const b = i % 256;
      const decision = limiter.check(`10.0.${a}.${b}`);
      assert.equal(decision.allowed, true);
    }

    // Re-checking the existing oldest key while at MAX_BUCKETS must NOT evict it before lookup
    const existingOldest = limiter.check('10.0.0.0');
    assert.equal(existingOldest.allowed, true);
    assert.equal(existingOldest.remaining, 3);

    // Next key (10.0.0.1) is now oldest; inserting 1,000 brand-new keys evicts 10.0.0.1 and keeps map bounded
    for (let i = 5_000; i < 6_000; i += 1) {
      const a = Math.floor(i / 256);
      const b = i % 256;
      const decision = limiter.check(`10.0.${a}.${b}`);
      assert.equal(decision.allowed, true);
    }
    const afterEviction = limiter.check('10.0.0.1');
    assert.equal(afterEviction.allowed, true);
    assert.equal(afterEviction.remaining, 4);
  });

  it('refunds a consumed quota slot and safely handles unknown IP or already-removed timestamp', () => {
    let clock = 10_000_000;
    const limiter = createRateLimiter({
      limit: 2,
      windowMs: 60_000,
      now: () => clock,
    });

    const first = limiter.check('203.0.113.55');
    clock += 1_000;
    const second = limiter.check('203.0.113.55');
    assert.equal(first.allowed, true);
    assert.equal(second.allowed, true);
    assert.equal(typeof first.timestamp, 'number');
    assert.equal(typeof second.timestamp, 'number');
    assert.equal(limiter.check('203.0.113.55').allowed, false);

    // Refund the second timestamp -> 1 slot restored
    limiter.refund('203.0.113.55', second.timestamp);
    // Double-refunding the same timestamp is a no-op
    limiter.refund('203.0.113.55', second.timestamp);
    // Unknown IP is safely ignored
    limiter.refund('198.51.100.250', second.timestamp);

    clock += 1_000;
    const retried = limiter.check('203.0.113.55');
    assert.equal(retried.allowed, true);
    assert.equal(retried.remaining, 0);
    assert.equal(limiter.check('203.0.113.55').allowed, false);

    // Refund without explicit timestamp pops most recent
    limiter.refund('203.0.113.55');
    const afterPop = limiter.check('203.0.113.55');
    assert.equal(afterPop.allowed, true);
    assert.equal(afterPop.remaining, 0);
  });
});

describe('extractClientIp', () => {
  it('returns anonymous when no proxy trust options or env flags are enabled', () => {
    const req = new Request('http://localhost/api/analyze', {
      headers: {
        'x-vercel-forwarded-for': '192.0.2.50',
        'cf-connecting-ip': '198.51.100.77',
        'x-real-ip': '198.51.100.10',
        'x-forwarded-for': '203.0.113.99',
      },
    });
    assert.equal(
      extractClientIp(req, {
        trustVercel: false,
        trustCloudflare: false,
        trustProxyHeaders: false,
      }),
      'anonymous'
    );
  });

  it('respects explicit trust flags and never falls through from Vercel to untrusted Cloudflare header', () => {
    const reqInvalidVercel = new Request('http://localhost/api/analyze', {
      headers: {
        'x-vercel-forwarded-for': 'not-an-ip',
        'cf-connecting-ip': '198.51.100.77',
        'x-real-ip': '198.51.100.10',
      },
    });
    assert.equal(
      extractClientIp(reqInvalidVercel, {
        trustVercel: true,
        trustCloudflare: false,
        trustProxyHeaders: false,
      }),
      'anonymous'
    );
    assert.equal(
      extractClientIp(reqInvalidVercel, {
        trustVercel: true,
        trustCloudflare: false,
        trustProxyHeaders: true,
      }),
      '198.51.100.10'
    );
    assert.equal(
      extractClientIp(reqInvalidVercel, {
        trustVercel: false,
        trustCloudflare: true,
        trustProxyHeaders: true,
      }),
      '198.51.100.77'
    );
  });

  it('prioritizes trusted headers, strips ports and ::ffff: IPv4-mapped IPv6, and rejects malformed IPv6', () => {
    const trustAll = {
      trustVercel: true,
      trustCloudflare: true,
      trustProxyHeaders: true,
    };

    const reqWithEdge = new Request('http://localhost/api/analyze', {
      headers: {
        'x-forwarded-for': '203.0.113.99',
        'x-real-ip': '198.51.100.10',
        'x-vercel-forwarded-for': '192.0.2.50',
      },
    });
    assert.equal(extractClientIp(reqWithEdge, trustAll), '192.0.2.50');

    const reqWithPort = new Request('http://localhost/api/analyze', {
      headers: { 'x-real-ip': '198.51.100.22:43210' },
    });
    assert.equal(extractClientIp(reqWithPort, trustAll), '198.51.100.22');

    const reqWithIpv6 = new Request('http://localhost/api/analyze', {
      headers: { 'x-forwarded-for': '[2001:DB8::1]:8443, 10.0.0.1' },
    });
    assert.equal(extractClientIp(reqWithIpv6, trustAll), '2001:db8::1');

    const reqMappedIpv4 = new Request('http://localhost/api/analyze', {
      headers: { 'x-forwarded-for': '::ffff:203.0.113.1' },
    });
    assert.equal(extractClientIp(reqMappedIpv4, trustAll), '203.0.113.1');

    const reqMappedUpperBracketed = new Request('http://localhost/api/analyze', {
      headers: { 'x-real-ip': '[::FFFF:203.0.113.2]:443' },
    });
    assert.equal(extractClientIp(reqMappedUpperBracketed, trustAll), '203.0.113.2');

    const reqMalformedIpv6 = new Request('http://localhost/api/analyze', {
      headers: { 'x-forwarded-for': '::::' },
    });
    assert.equal(extractClientIp(reqMalformedIpv6, trustAll), 'anonymous');

    const reqBadIpv6Tail = new Request('http://localhost/api/analyze', {
      headers: { 'x-forwarded-for': '[2001:db8::1]garbage' },
    });
    assert.equal(extractClientIp(reqBadIpv6Tail, trustAll), 'anonymous');
  });

  it('falls back to anonymous for missing or spoofed non-IP header values', () => {
    const trustAll = {
      trustVercel: true,
      trustCloudflare: true,
      trustProxyHeaders: true,
    };
    const reqInvalid = new Request('http://localhost/api/analyze', {
      headers: { 'x-forwarded-for': 'spoofed-arbitrary-key-12345' },
    });
    assert.equal(extractClientIp(reqInvalid, trustAll), 'anonymous');

    const reqEmpty = new Request('http://localhost/api/analyze');
    assert.equal(extractClientIp(reqEmpty, trustAll), 'anonymous');
  });
});
