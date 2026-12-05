import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkRateLimit, resetRateLimitStore } from '@/lib/rate-limit';

describe('checkRateLimit', () => {
  beforeEach(() => {
    resetRateLimitStore();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-05T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('allows requests up to the limit and blocks subsequent ones', () => {
    const first = checkRateLimit('user:1', { limit: 2, windowMs: 10_000 });
    const second = checkRateLimit('user:1', { limit: 2, windowMs: 10_000 });
    const third = checkRateLimit('user:1', { limit: 2, windowMs: 10_000 });

    expect(first.allowed).toBe(true);
    expect(first.remaining).toBe(1);
    expect(second.allowed).toBe(true);
    expect(second.remaining).toBe(0);
    expect(third.allowed).toBe(false);
    expect(third.remaining).toBe(0);
    expect(third.retryAfterSeconds).toBe(10);
  });

  it('tracks different keys independently', () => {
    checkRateLimit('user:1', { limit: 1, windowMs: 10_000 });
    const blocked = checkRateLimit('user:1', { limit: 1, windowMs: 10_000 });
    const otherUser = checkRateLimit('user:2', { limit: 1, windowMs: 10_000 });

    expect(blocked.allowed).toBe(false);
    expect(otherUser.allowed).toBe(true);
  });

  it('resets allowance after window expires', () => {
    checkRateLimit('user:1', { limit: 1, windowMs: 5_000 });
    expect(checkRateLimit('user:1', { limit: 1, windowMs: 5_000 }).allowed).toBe(false);

    vi.advanceTimersByTime(5_001);
    expect(checkRateLimit('user:1', { limit: 1, windowMs: 5_000 }).allowed).toBe(true);
  });
});
