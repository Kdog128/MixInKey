import { describe, expect, it } from "vitest";
import { RateLimiter } from "@/lib/requests/rate-limit";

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
