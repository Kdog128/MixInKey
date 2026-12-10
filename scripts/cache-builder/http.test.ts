import { afterEach, describe, expect, it, vi } from "vitest";
import { calls, request } from "./http";

describe("request", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("gives every retry its own timeout, so a Retry-After wait can't expire the next attempt", async () => {
    const signals: AbortSignal[] = [];
    const responses = [new Response(null, { status: 429, headers: { "retry-after": "0" } }), new Response("{}", { status: 200 })];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      signals.push(init.signal!);
      return responses.shift()!;
    });
    const before = calls.deezer ?? 0;
    const res = await request("deezer", "https://api.deezer.com/track/1");
    expect((calls.deezer ?? 0) - before).toBe(2); // the retry is paced and counted too
    expect(res?.status).toBe(200);
    expect(signals).toHaveLength(2);
    expect(signals[0]).not.toBe(signals[1]);
  });
});
