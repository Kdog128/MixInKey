import { describe, expect, it, vi } from "vitest";
import { createLimiter, createWindowBudget, fetchWithBackoff, retryAfterMs } from "@/lib/recs/limiter";

describe("createLimiter", () => {
  it("never runs more than n tasks at once", async () => {
    const limit = createLimiter(5);
    let active = 0;
    let peak = 0;
    const results = await Promise.all(
      Array.from({ length: 50 }, (_, i) =>
        limit(async () => {
          peak = Math.max(peak, ++active);
          await new Promise((resolve) => setTimeout(resolve, 2));
          active--;
          return i;
        })
      )
    );
    expect(peak).toBe(5);
    expect(results).toEqual(Array.from({ length: 50 }, (_, i) => i));
  });

  it("frees the slot when a task throws before returning a promise", async () => {
    const limit = createLimiter(1);
    const syncThrow = (() => {
      throw new Error("sync");
    }) as unknown as () => Promise<string>;
    await expect(limit(syncThrow)).rejects.toThrow("sync");
    const stuck = new Promise((resolve) => setTimeout(() => resolve("stuck"), 200));
    expect(await Promise.race([limit(async () => "ok"), stuck])).toBe("ok");
  });

  it("keeps going after a task rejects", async () => {
    const limit = createLimiter(1);
    await expect(limit(() => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    await expect(limit(async () => "ok")).resolves.toBe("ok");
  });
});

describe("retryAfterMs", () => {
  it("parses seconds and HTTP dates", () => {
    expect(retryAfterMs("2")).toBe(2000);
    expect(retryAfterMs(new Date(10_000).toUTCString(), 4_000)).toBe(6000);
    expect(retryAfterMs(null)).toBeNull();
  });
});

describe("fetchWithBackoff", () => {
  const response = (status: number, headers: Record<string, string> = {}) =>
    new Response(null, { status, headers });

  it("retries 429s, honouring Retry-After, then succeeds", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response(429, { "retry-after": "1" }))
      .mockResolvedValueOnce(response(200));
    const wait = vi.fn(async () => {});
    const onRateLimited = vi.fn();

    const res = await fetchWithBackoff("https://x", {}, { fetcher, wait, onRateLimited });
    expect(res.status).toBe(200);
    expect(wait).toHaveBeenCalledWith(1000);
    expect(onRateLimited).toHaveBeenCalledWith(1000);
  });

  it("uses exponential delays without Retry-After and gives up after the retry budget", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => response(429));
    const wait = vi.fn(async () => {});

    const res = await fetchWithBackoff("https://x", {}, { fetcher, wait, retries: 2, baseDelayMs: 100 });
    expect(res.status).toBe(429);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(wait.mock.calls).toEqual([[100], [200]]);
  });

  it("doesn't hold the request when the server asks for a long wait", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response(429, { "retry-after": "60" }));
    const wait = vi.fn(async () => {});
    const onRateLimited = vi.fn();

    const res = await fetchWithBackoff("https://x", {}, { fetcher, wait, onRateLimited });
    expect(res.status).toBe(429);
    expect(wait).not.toHaveBeenCalled();
    expect(onRateLimited).toHaveBeenCalledWith(60_000);
  });

  it("passes other errors straight through", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response(404));
    expect((await fetchWithBackoff("https://x", {}, { fetcher })).status).toBe(404);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe("createWindowBudget", () => {
  it("allows max calls per rolling window", () => {
    let now = 0;
    const budget = createWindowBudget(2, 1000, () => now);
    expect([budget.take(), budget.take(), budget.take()]).toEqual([true, true, false]);
    now = 999;
    expect(budget.take()).toBe(false);
    now = 1000;
    expect(budget.take()).toBe(true);
  });
});
