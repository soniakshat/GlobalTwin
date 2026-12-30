export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

const DEFAULT_MAX_REQUESTS = 30;
const DEFAULT_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
const MAX_TRACKED_KEYS = 2000;

const globalRateLimitState = globalThis as typeof globalThis & {
  __globalTwinRateLimitMap?: Map<string, number[]>;
};

function getRateLimitMap(): Map<string, number[]> {
  if (!globalRateLimitState.__globalTwinRateLimitMap) {
    globalRateLimitState.__globalTwinRateLimitMap = new Map<string, number[]>();
  }
  return globalRateLimitState.__globalTwinRateLimitMap;
}

/**
 * Lightweight in-memory sliding-window rate limiter keyed by client IP.
 * Capped at 2,000 tracked keys to prevent unbounded memory growth.
 */
export function checkRateLimit(
  key: string,
  maxRequests: number = DEFAULT_MAX_REQUESTS,
  windowMs: number = DEFAULT_WINDOW_MS
): RateLimitResult {
  const store = getRateLimitMap();
  const now = Date.now();
  const cutoff = now - windowMs;

  // Prune expired entries when map approaches capacity
  if (store.size >= MAX_TRACKED_KEYS) {
    for (const [k, timestamps] of store.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        store.delete(k);
      } else {
        store.set(k, fresh);
      }
    }
    // If still full after pruning, evict oldest entries
    while (store.size >= MAX_TRACKED_KEYS) {
      const oldestKey = store.keys().next().value;
      if (!oldestKey) break;
      store.delete(oldestKey);
    }
  }

  const normalizedKey = (key || 'local').trim().slice(0, 128);
  const existing = store.get(normalizedKey) ?? [];
  const active = existing.filter((ts) => ts > cutoff);

  if (active.length >= maxRequests) {
    const oldestActive = active[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldestActive + windowMs - now) / 1000)
    );
    store.delete(normalizedKey);
    store.set(normalizedKey, active);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  active.push(now);
  store.delete(normalizedKey);
  store.set(normalizedKey, active);

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - active.length),
    retryAfterSeconds: 0,
  };
}
