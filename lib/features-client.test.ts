import { afterEach, describe, expect, it, vi } from "vitest";
import { CLIENT_ANALYSIS_TIMEOUT_MS, SERVER_ANALYSIS_BUDGET_MS, STILL_ANALYZING_AFTER_MS } from "@/lib/analysis-timing";
import { requestFeatures } from "@/lib/features-client";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** fetch that answers only when its signal aborts (a lookup that never finishes). */
const hanging = () =>
  vi.fn((_input: string, init: RequestInit) => new Promise<Response>((_, reject) => init.signal?.addEventListener("abort", () => reject(init.signal?.reason))));

describe("analysis timing", () => {
  it("~12 s in the browser, a second more than the server's budget; 'still analyzing' well before", () => {
    expect(CLIENT_ANALYSIS_TIMEOUT_MS).toBe(12_000);
    expect(SERVER_ANALYSIS_BUDGET_MS).toBeLessThan(CLIENT_ANALYSIS_TIMEOUT_MS);
    expect(STILL_ANALYZING_AFTER_MS).toBeLessThan(SERVER_ANALYSIS_BUDGET_MS);
  });
});

describe("requestFeatures", () => {
  it("answers the features and whether the server ran out of time", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ features: [{ bpm: 124 }], timed_out: true })));
    expect(await requestFeatures([{ id: "a" }])).toEqual({ features: [{ bpm: 124 }], timedOut: true, rateLimited: null, error: null });
  });

  it("stops waiting at the deadline instead of hanging", async () => {
    vi.stubGlobal("fetch", hanging());
    const reply = await requestFeatures([{ id: "a" }], { timeoutMs: 30 });
    expect(reply).toEqual({ features: null, timedOut: true, rateLimited: null, error: "The lookup took too long." });
  });

  it("a body that stalls past the deadline is a timeout; a caller's abort while reading rejects", async () => {
    /** Headers arrive at once; the body only ends (with the signal's reason) when the signal aborts. */
    const stallingBody = vi.fn(async (_input: string, init: RequestInit) => {
      const body = new ReadableStream({ start: (controller) => init.signal?.addEventListener("abort", () => controller.error(init.signal?.reason)) });
      return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
    });
    vi.stubGlobal("fetch", stallingBody);
    expect(await requestFeatures([{ id: "a" }], { timeoutMs: 30 })).toEqual({ features: null, timedOut: true, rateLimited: null, error: "The lookup took too long." });
    const controller = new AbortController();
    const pending = requestFeatures([{ id: "a" }], { signal: controller.signal });
    await new Promise((resolve) => setTimeout(resolve, 10));
    controller.abort(new DOMException("gone", "AbortError"));
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });

  it("without AbortSignal.any, an already-aborted caller signal still rejects", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_input: string, init: RequestInit) => {
      if (init.signal?.aborted) throw init.signal.reason;
      return Response.json({ features: [{ bpm: 124 }] });
    }));
    const any = AbortSignal.any;
    Object.defineProperty(AbortSignal, "any", { value: undefined, configurable: true });
    try {
      const controller = new AbortController();
      controller.abort(new DOMException("gone", "AbortError"));
      await expect(requestFeatures([{ id: "a" }], { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    } finally {
      Object.defineProperty(AbortSignal, "any", { value: any, configurable: true });
    }
  });

  it("a body that isn't JSON still answers (as an error for a failed status)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>Bad gateway</html>", { status: 502 })));
    expect(await requestFeatures([{ id: "a" }])).toEqual({ features: null, timedOut: false, rateLimited: null, error: "Lookup failed (502)" });
  });

  it("reports a rate limit with its wait", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Too many track lookups." }, { status: 429, headers: { "Retry-After": "7" } })));
    expect(await requestFeatures([{ id: "a" }])).toEqual({ features: null, timedOut: false, rateLimited: 7000, error: "Too many track lookups." });
  });

  it("a network failure is an error, not a throw; the caller's abort still rejects", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    expect((await requestFeatures([{ id: "a" }])).error).toMatch(/connection/);
    vi.stubGlobal("fetch", hanging());
    const controller = new AbortController();
    const pending = requestFeatures([{ id: "a" }], { signal: controller.signal });
    controller.abort(new DOMException("gone", "AbortError"));
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
});
