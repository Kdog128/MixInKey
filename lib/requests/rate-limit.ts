/**
 * A sliding-window rate limiter, pure (time is passed in): each key may take
 * at most `limit` hits in any `windowMs`. `take` checks every rule first and
 * only records the hit when all of them allow it, so a refused attempt
 * doesn't use up anyone's allowance.
 *
 * The public guest routes keep one limiter per action in server memory
 * (`lib/requests/store.ts`), keyed per guest (a salted fingerprint, never a
 * raw IP) and per token (the whole room), with the durable per-guest checks
 * on `guest_requests` on top. Memory is bounded: past `maxKeys` the least
 * recently used keys are dropped.
 *
 * Key exports: `RateLimiter`, `RateRule`, `RateDecision`.
 */

export interface RateRule {
  limit: number;
  windowMs: number;
}

export type RateDecision = { ok: true } | { ok: false; retryAfterMs: number };

export class RateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly span: number;

  constructor(
    private readonly rules: readonly RateRule[],
    private readonly maxKeys = 10_000
  ) {
    this.span = Math.max(...rules.map((rule) => rule.windowMs));
  }

  /** Checks `keys` (each against every rule) and records one hit on each when all allow it. */
  take(keys: readonly string[], now: number): RateDecision {
    let retryAfterMs = 0;
    for (const key of keys) {
      const recent = this.recent(key, now);
      for (const { limit, windowMs } of this.rules) {
        const inWindow = recent.filter((at) => at > now - windowMs);
        if (inWindow.length >= limit) retryAfterMs = Math.max(retryAfterMs, inWindow[inWindow.length - limit] + windowMs - now);
      }
    }
    if (retryAfterMs > 0) return { ok: false, retryAfterMs };
    for (const key of keys) {
      const recent = this.recent(key, now);
      // Re-inserted, so the map's order is least recently used first.
      this.hits.delete(key);
      this.hits.set(key, [...recent, now]);
    }
    this.trim();
    return { ok: true };
  }

  private recent(key: string, now: number): number[] {
    return (this.hits.get(key) ?? []).filter((at) => at > now - this.span);
  }

  /** Past `maxKeys`, the least recently used keys go (they are first in the map). */
  private trim() {
    for (const key of this.hits.keys()) {
      if (this.hits.size <= this.maxKeys) break;
      this.hits.delete(key);
    }
  }
}
