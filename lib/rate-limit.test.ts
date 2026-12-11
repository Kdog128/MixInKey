import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RateLimiter, ROUTE_LIMITS, limitRoute, requestIp, resetRouteLimits } from "@/lib/rate-limit";

describe("RateLimiter", () => {
  it("allows `limit` hits per window, then says when to retry", () => {
    const limiter = new RateLimiter([{ limit: 3, windowMs: 60_000 }]);
    expect([0, 1000, 2000].map((t) => limiter.take(["guest"], t).ok)).toEqual([true, true, true]);
    expect(limiter.take(["guest"], 3000)).toEqual({ ok: false, retryAfterMs: 57_000 });
    expect(limiter.take(["guest"], 60_001).ok).toBe(true);
  });

  it("slides: the oldest hit leaving the window frees one slot", () => {
    const limiter = new RateLimiter([{ limit: 2, windowMs: 10_000 }]);
    limiter.take(["k"], 0);
    limiter.take(["k"], 6000);
    expect(limiter.take(["k"], 9000).ok).toBe(false);
    expect(limiter.take(["k"], 10_001).ok).toBe(true);
    expect(limiter.take(["k"], 10_002)).toEqual({ ok: false, retryAfterMs: 5998 });
  });

  it("applies every rule (a burst and a sustained rate)", () => {
    const limiter = new RateLimiter([
      { limit: 2, windowMs: 1000 },
      { limit: 5, windowMs: 60_000 },
    ]);
    expect(limiter.take(["k"], 0).ok).toBe(true);
    expect(limiter.take(["k"], 10).ok).toBe(true);
    expect(limiter.take(["k"], 20).ok).toBe(false);
    for (const t of [1100, 2200, 3300]) expect(limiter.take(["k"], t).ok).toBe(true);
    const refused = limiter.take(["k"], 4400);
    expect(refused.ok).toBe(false);
    expect(refused.ok === false && refused.retryAfterMs).toBe(55_600);
  });

  it("checks the guest and the room together, and a refusal costs neither", () => {
    const limiter = new RateLimiter([{ limit: 2, windowMs: 60_000 }]);
    expect(limiter.take(["guest:a", "room"], 0).ok).toBe(true);
    expect(limiter.take(["guest:b", "room"], 1).ok).toBe(true);
    // The room is full: guest c is refused and nothing is recorded for c.
    expect(limiter.take(["guest:c", "room"], 2).ok).toBe(false);
    expect(limiter.take(["guest:c"], 3).ok).toBe(true);
    expect(limiter.take(["guest:c"], 4).ok).toBe(true);
    expect(limiter.take(["guest:c"], 5).ok).toBe(false);
  });

  it("keeps memory bounded", () => {
    const limiter = new RateLimiter([{ limit: 1, windowMs: 1000 }], 100);
    for (let i = 0; i < 1000; i++) limiter.take([`k${i}`], i);
    expect((limiter as unknown as { hits: Map<string, number[]> }).hits.size).toBeLessThanOrEqual(100);
    // The newest keys are still limited.
    expect(limiter.take(["k999"], 1000).ok).toBe(false);
  });
});

describe("RateLimiter.takeAll", () => {
  it("records on every limiter only when all allow", () => {
    const guest = new RateLimiter([{ limit: 2, windowMs: 60_000 }]);
    const room = new RateLimiter([{ limit: 3, windowMs: 60_000 }]);
    expect(RateLimiter.takeAll([[guest, ["a"]], [room, ["r"]]], 0).ok).toBe(true);
    expect(RateLimiter.takeAll([[guest, ["a"]], [room, ["r"]]], 1).ok).toBe(true);
    const refused = RateLimiter.takeAll([[guest, ["a"]], [room, ["r"]]], 2);
    expect(refused).toEqual({ ok: false, retryAfterMs: 59_998 });
    // The room only spent two of its three: guest b still gets in.
    expect(RateLimiter.takeAll([[guest, ["b"]], [room, ["r"]]], 3).ok).toBe(true);
    expect(room.check(["r"], 4).ok).toBe(false);
  });
});

describe("limitRoute", () => {
  const from = (ip: string) => ({ headers: new Headers({ "x-forwarded-for": `${ip}, 10.0.0.1` }) });

  beforeEach(() => resetRouteLimits());
  afterEach(() => vi.unstubAllEnvs());

  it("answers a 429 with Retry-After once an IP is over the policy, and other IPs still get in", async () => {
    const { limit, windowMs } = ROUTE_LIMITS.research.ip[0];
    for (let i = 0; i < limit; i++) expect(limitRoute(from("1.2.3.4"), "research", { now: i })).toBeNull();
    const refused = limitRoute(from("1.2.3.4"), "research", { now: limit });
    expect(refused?.status).toBe(429);
    expect(refused?.headers.get("Retry-After")).toBe(String(Math.ceil(windowMs / 1000)));
    expect(refused?.headers.get("Cache-Control")).toBe("no-store");
    expect(await refused?.json()).toEqual({ error: ROUTE_LIMITS.research.message, code: "rate_limited", retry_after_ms: windowMs - limit });
    expect(limitRoute(from("5.6.7.8"), "research", { now: limit })).toBeNull();
    expect(limitRoute(from("1.2.3.4"), "research", { now: windowMs + 1 })).toBeNull();
  });

  it("keeps a bucket per route", () => {
    for (let i = 0; i < ROUTE_LIMITS.research.ip[0].limit; i++) limitRoute(from("1.1.1.1"), "research", { now: i });
    expect(limitRoute(from("1.1.1.1"), "research", { now: 100 })?.status).toBe(429);
    expect(limitRoute(from("1.1.1.1"), "festival", { now: 100 })).toBeNull();
  });

  it("limits a key (an email) across IPs, case-insensitively", () => {
    const { limit } = ROUTE_LIMITS.signInEmail.key[0];
    for (let i = 0; i < limit; i++) expect(limitRoute(from(`9.9.9.${i}`), "signInEmail", { key: i % 2 ? "DJ@x.io" : "dj@x.io", now: i })).toBeNull();
    expect(limitRoute(from("9.9.9.99"), "signInEmail", { key: "dj@x.io", now: limit })?.status).toBe(429);
    expect(limitRoute(from("9.9.9.99"), "signInEmail", { key: "other@x.io", now: limit })).toBeNull();
  });

  it("caps the whole instance with the global rule", () => {
    const { limit } = ROUTE_LIMITS.search.global[0];
    for (let i = 0; i < limit; i++) expect(limitRoute(from(`10.${i >> 8}.${i & 255}.1`), "search", { now: i })).toBeNull();
    expect(limitRoute(from("172.16.0.1"), "search", { now: limit })?.status).toBe(429);
  });

  it("falls back to x-real-ip, then one shared local bucket", () => {
    expect(requestIp({ headers: new Headers({ "x-real-ip": "7.7.7.7" }) })).toBe("7.7.7.7");
    expect(requestIp({ headers: new Headers() })).toBe("local");
  });

  it("scales the limits by RATE_LIMIT_SCALE in mock mode only", () => {
    const { limit } = ROUTE_LIMITS.research.ip[0];
    vi.stubEnv("RATE_LIMIT_SCALE", "3");
    vi.stubEnv("MOCK_APIS", "");
    for (let i = 0; i < limit; i++) limitRoute(from("2.2.2.2"), "research", { now: i });
    expect(limitRoute(from("2.2.2.2"), "research", { now: limit })?.status).toBe(429);
    vi.stubEnv("MOCK_APIS", "1");
    for (let i = 0; i < limit * 3; i++) expect(limitRoute(from("3.3.3.3"), "research", { now: i })).toBeNull();
    expect(limitRoute(from("3.3.3.3"), "research", { now: limit * 3 })?.status).toBe(429);
  });
});
