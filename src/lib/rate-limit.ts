import { getOptionalEnv } from '@/lib/env';

export interface RateLimitOptions {
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

const store = new Map<string, Bucket>();
let lastPrune = Date.now();
const PRUNE_INTERVAL_MS = 60_000;

function pruneExpired(now: number): void {
  if (now - lastPrune < PRUNE_INTERVAL_MS) return;
  lastPrune = now;
  for (const [key, bucket] of store.entries()) {
    if (bucket.resetAt <= now) {
      store.delete(key);
    }
  }
}

/**
 * In-memory fixed-window rate limiter (local dev, tests, or single-instance fallback).
 */
export function checkRateLimit(key: string, options: RateLimitOptions): RateLimitResult {
  const now = Date.now();
  pruneExpired(now);

  const existing = store.get(key);
  if (!existing || existing.resetAt <= now) {
    const resetAt = now + options.windowMs;
    store.set(key, { count: 1, resetAt });
    return {
      allowed: true,
      remaining: Math.max(0, options.limit - 1),
      resetAt,
      retryAfterSeconds: Math.ceil(options.windowMs / 1000),
    };
  }

  if (existing.count >= options.limit) {
    return {
      allowed: false,
      remaining: 0,
      resetAt: existing.resetAt,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, options.limit - existing.count),
    resetAt: existing.resetAt,
    retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
  };
}

/**
 * Distributed rate limiter: uses Upstash Redis REST pipeline when configured,
 * falling back to in-memory rate limiting otherwise.
 */
export async function checkRateLimitAsync(
  key: string,
  options: RateLimitOptions
): Promise<RateLimitResult> {
  const redisUrl = getOptionalEnv('UPSTASH_REDIS_REST_URL');
  const redisToken = getOptionalEnv('UPSTASH_REDIS_REST_TOKEN');

  if (!redisUrl || !redisToken) {
    return checkRateLimit(key, options);
  }

  const windowSeconds = Math.max(1, Math.ceil(options.windowMs / 1000));
  const namespacedKey = `ratelimit:${key}`;

  try {
    const res = await fetch(`${redisUrl.replace(/\/+$/, '')}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${redisToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        ['INCR', namespacedKey],
        ['EXPIRE', namespacedKey, windowSeconds, 'NX'],
        ['TTL', namespacedKey],
      ]),
    });

    if (!res.ok) {
      return checkRateLimit(key, options);
    }

    const payload = (await res.json()) as Array<{ result?: number }>;
    const count = Number(payload[0]?.result ?? 1);
    const ttl = Math.max(1, Number(payload[2]?.result ?? windowSeconds));
    const resetAt = Date.now() + ttl * 1000;

    return {
      allowed: count <= options.limit,
      remaining: Math.max(0, options.limit - count),
      resetAt,
      retryAfterSeconds: ttl,
    };
  } catch {
    return checkRateLimit(key, options);
  }
}

export function resetRateLimitStore(): void {
  store.clear();
  lastPrune = Date.now();
}
