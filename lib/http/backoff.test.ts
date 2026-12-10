import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CIRCUIT_HEADER,
  backoffClock,
  backoffDelay,
  cooldownLeft,
  coolDown,
  isCircuitResponse,
  providerAvailable,
  providerFetch,
  resetCooldowns,
  retryAfterMs,
} from "@/lib/http/backoff";

/** A fake clock: sleeping advances it, nothing really waits. */
function fakeClock(start = 1_000_000) {
  let now = start;
  const sleeps: number[] = [];
  vi.spyOn(backoffClock, "now").mockImplementation(() => now);
  vi.spyOn(backoffClock, "random").mockReturnValue(0.5);
  vi.spyOn(backoffClock, "sleep").mockImplementation(async (ms) => {
    sleeps.push(ms);
    now += ms;
  });
  return { sleeps, advance: (ms: number) => (now += ms), now: () => now };
}

/** fetch answering the given statuses in order (the last one repeats), counting calls. */
function answers(...replies: (number | [number, Record<string, string>])[]) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL) => {
      calls.push(String(input));
      const reply = replies[Math.min(calls.length - 1, replies.length - 1)];
      const [status, headers] = Array.isArray(reply) ? reply : [reply, {}];
      return new Response(status === 200 ? "{}" : "busy", { status, headers });
    })
  );
  return calls;
}

beforeEach(() => {
  resetCooldowns();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("retryAfterMs", () => {
  it("reads delta seconds and HTTP dates", () => {
    expect(retryAfterMs("2")).toBe(2000);
    expect(retryAfterMs("0.5")).toBe(500);
    expect(retryAfterMs("Wed, 09 Dec 2026 16:00:10 GMT", Date.parse("Wed, 09 Dec 2026 16:00:00 GMT"))).toBe(10_000);
    expect(retryAfterMs("Wed, 09 Dec 2026 15:59:00 GMT", Date.parse("Wed, 09 Dec 2026 16:00:00 GMT"))).toBe(0);
    expect(retryAfterMs(null)).toBeNull();
    expect(retryAfterMs("soon")).toBeNull();
  });
});

describe("backoffDelay", () => {
  it("doubles per retry with half of it jittered", () => {
    expect(backoffDelay(0, 400, 0)).toBe(200);
    expect(backoffDelay(0, 400, 0.999)).toBe(400);
    expect(backoffDelay(1, 400, 0.5)).toBe(600);
    expect(backoffDelay(2, 400, 1)).toBe(1600);
  });
});

describe("providerFetch", () => {
  it("passes a success straight through", async () => {
    const clock = fakeClock();
    const calls = answers(200);
    const res = await providerFetch("deezer", "https://api.deezer.com/search?q=x");
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(clock.sleeps).toEqual([]);
  });

  it("waits for Retry-After, then retries", async () => {
    const clock = fakeClock();
    const calls = answers([429, { "retry-after": "1" }], 200);
    const res = await providerFetch("deezer", "https://api.deezer.com/search?q=x");
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(clock.sleeps).toEqual([1000]);
    expect(providerAvailable("deezer")).toBe(true);
  });

  it("backs off exponentially with jitter when there's no Retry-After", async () => {
    const clock = fakeClock();
    answers(429, 429, 200);
    const res = await providerFetch("lastfm", "https://ws.audioscrobbler.com/2.0/");
    expect(res.status).toBe(200);
    // baseMs 400: 200 + 0.5×200, then 400 + 0.5×400.
    expect(clock.sleeps).toEqual([300, 600]);
  });

  it("gives up after `attempts`, opens the circuit and answers the next call locally", async () => {
    const clock = fakeClock();
    const calls = answers([429, { "retry-after": "1" }]);
    const res = await providerFetch("getsongbpm", "https://api.getsong.co/search/?lookup=x");
    expect(res.status).toBe(429);
    expect(calls).toHaveLength(2);
    expect(clock.sleeps).toEqual([1000]);
    expect(cooldownLeft("getsongbpm")).toBe(1000);

    const skipped = await providerFetch("getsongbpm", "https://api.getsong.co/search/?lookup=y");
    expect(skipped.status).toBe(429);
    expect(skipped.headers.get(CIRCUIT_HEADER)).toBe("open");
    expect(skipped.headers.get("retry-after")).toBe("1");
    expect(isCircuitResponse(skipped)).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it("doesn't retry once another call has opened the circuit during the wait", async () => {
    const clock = fakeClock();
    const calls = answers([429, { "retry-after": "1" }], 200);
    vi.mocked(backoffClock.sleep).mockImplementationOnce(async (ms) => {
      clock.advance(ms);
      coolDown("deezer", 30_000); // a concurrent call gave up meanwhile
    });
    const res = await providerFetch("deezer", "https://api.deezer.com/search?q=x");
    expect(isCircuitResponse(res)).toBe(true);
    expect(res.headers.get("retry-after")).toBe("30");
    expect(calls).toHaveLength(1);
  });

  it("closes the circuit when the cooldown ends", async () => {
    const clock = fakeClock();
    const calls = answers([429, { "retry-after": "1" }], [429, { "retry-after": "1" }], 200);
    await providerFetch("getsongbpm", "https://api.getsong.co/search/?lookup=x");
    clock.advance(1001);
    expect(providerAvailable("getsongbpm")).toBe(true);
    const res = await providerFetch("getsongbpm", "https://api.getsong.co/search/?lookup=x");
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(3);
  });

  it("doesn't wait out a Retry-After longer than maxWaitMs: gives up at once and cools down that long", async () => {
    const clock = fakeClock();
    const calls = answers([429, { "retry-after": "30" }]);
    const res = await providerFetch("spotify", "https://api.spotify.com/v1/search?q=x");
    expect(res.status).toBe(429);
    expect(calls).toHaveLength(1);
    expect(clock.sleeps).toEqual([]);
    expect(cooldownLeft("spotify")).toBe(30_000);
  });

  it("stays inside the total budget", async () => {
    const clock = fakeClock();
    const calls = answers([429, { "retry-after": "1.2" }]);
    // budget 2.5 s: one 1.2 s wait fits, a second doesn't.
    const res = await providerFetch("deezer", "https://api.deezer.com/search?q=x", {}, { attempts: 5 });
    expect(res.status).toBe(429);
    expect(calls).toHaveLength(3);
    expect(clock.sleeps).toEqual([1200, 1200]);
  });

  it("cools down for cooldownMs after a final 429 without Retry-After", async () => {
    fakeClock();
    answers(429);
    await providerFetch("getsongbpm", "https://api.getsong.co/search/");
    expect(cooldownLeft("getsongbpm")).toBe(30_000);
  });

  it("retries a 503 but doesn't open the circuit for it", async () => {
    const clock = fakeClock();
    const calls = answers(503);
    const res = await providerFetch("reccobeats", "https://api.reccobeats.com/v1/track");
    expect(res.status).toBe(503);
    expect(calls).toHaveLength(2);
    expect(clock.sleeps).toHaveLength(1);
    expect(providerAvailable("reccobeats")).toBe(true);
  });

  it("MusicBrainz doesn't retry and cools down on its throttling 503", async () => {
    const clock = fakeClock();
    const calls = answers(503);
    expect((await providerFetch("musicbrainz", "https://musicbrainz.org/ws/2/recording")).status).toBe(503);
    expect(calls).toHaveLength(1);
    expect(clock.sleeps).toEqual([]);
    expect(cooldownLeft("musicbrainz")).toBe(10_000);
  });

  it("Perplexity retries a 5xx once and a 429 twice", async () => {
    fakeClock();
    const fivexx = answers(500);
    expect((await providerFetch("perplexity", "https://api.perplexity.ai/chat/completions")).status).toBe(500);
    expect(fivexx).toHaveLength(2);
    const limited = answers(429);
    expect((await providerFetch("perplexity", "https://api.perplexity.ai/chat/completions")).status).toBe(429);
    expect(limited).toHaveLength(3);
  });

  it("keeps the longer of two cooldowns", () => {
    fakeClock();
    coolDown("lastfm", 5000);
    coolDown("lastfm", 1000);
    expect(cooldownLeft("lastfm")).toBe(5000);
  });

  it("lets the caller's abort interrupt a wait", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    answers([429, { "retry-after": "1" }], 200);
    const controller = new AbortController();
    const pending = providerFetch("deezer", "https://api.deezer.com/search?q=x", { signal: controller.signal });
    setTimeout(() => controller.abort(new Error("gone")), 10);
    await expect(pending).rejects.toThrow("gone");
  });

  it("times out each attempt with timeoutMs", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((_input: string, init: RequestInit) => new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(init.signal?.reason))))
    );
    await expect(providerFetch("deezer", "https://api.deezer.com/search?q=x", {}, { timeoutMs: 20 })).rejects.toMatchObject({ name: "TimeoutError" });
  });
});
