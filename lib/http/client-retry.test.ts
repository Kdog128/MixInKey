import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchWaitingOutLimits, jsonOrEmpty, rateLimitWait, waitSeconds } from "@/lib/http/client-retry";

const limited = (seconds: string) => new Response("{}", { status: 429, headers: { "retry-after": seconds } });

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("rateLimitWait / waitSeconds", () => {
  it("reads Retry-After from a 429 only", () => {
    expect(rateLimitWait(limited("3"))).toBe(3000);
    expect(rateLimitWait(new Response("{}", { status: 429 }))).toBe(5000);
    expect(rateLimitWait(new Response("{}", { status: 503, headers: { "retry-after": "3" } }))).toBeNull();
    expect(waitSeconds(200)).toBe("1 s");
    expect(waitSeconds(12_001)).toBe("13 s");
  });
});

describe("fetchWaitingOutLimits", () => {
  it("waits out a 429 and tries again", async () => {
    vi.useFakeTimers();
    const replies = [limited("2"), new Response("ok")];
    vi.stubGlobal("fetch", vi.fn(async () => replies.shift()!));
    const waits: number[] = [];
    const pending = fetchWaitingOutLimits("/api/spotify/search?q=x", {}, { onWait: (ms) => waits.push(ms) });
    await vi.advanceTimersByTimeAsync(2000);
    expect((await pending).status).toBe(200);
    expect(waits).toEqual([2000]);
  });

  it("gives the 429 back when the wait is too long or retries run out", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => limited("120")));
    expect((await fetchWaitingOutLimits("/x", {}, { maxWaitMs: 60_000 })).status).toBe(429);
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => limited("1"));
    vi.stubGlobal("fetch", fetchMock);
    const pending = fetchWaitingOutLimits("/x", {}, { retries: 2 });
    await vi.advanceTimersByTimeAsync(5000);
    expect((await pending).status).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("stops waiting when aborted", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => limited("30")));
    const controller = new AbortController();
    const pending = fetchWaitingOutLimits("/x", { signal: controller.signal });
    setTimeout(() => controller.abort(new DOMException("stop", "AbortError")), 10);
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("jsonOrEmpty", () => {
  it("reads JSON, answers {} for a body that isn't JSON, and rethrows an abort while reading", async () => {
    expect(await jsonOrEmpty(Response.json({ tracks: [1] }))).toEqual({ tracks: [1] });
    expect(await jsonOrEmpty(new Response("<html>busy</html>"))).toEqual({});
    // The import dialog was closed while a body was still arriving: the import must stop, not carry on with {}.
    const aborted = new Response(
      new ReadableStream({
        start(controller) {
          controller.error(new DOMException("The user aborted a request.", "AbortError"));
        },
      })
    );
    await expect(jsonOrEmpty(aborted)).rejects.toMatchObject({ name: "AbortError" });
  });
});
