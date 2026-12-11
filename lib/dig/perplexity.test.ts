import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { resetCooldowns } from "@/lib/http/backoff";
import { CANDIDATES_JSON_SCHEMA, dedupeCandidates, parseCandidates } from "@/lib/dig/candidates";
import { perplexityApi, PerplexityError, searchPerplexity } from "@/lib/dig/perplexity";
import { buildRefillSearch, buildSearches } from "@/lib/dig/prompts";
import { installMockMode } from "@/lib/mock/install";
import { mockCatalogTrack } from "@/lib/mock/providers/perplexity";

const input = {
  brief: "Rooftop day party: deep and Afro house through golden hour, then UK garage to finish.",
  settings: { genres: ["Afro House", "UK Garage"], popularity: 40, wanted: [{ title: "Umoya", artist: "Amani Sol" }] },
  taste: ["Disco, funk and nu-disco? Not my lane (no disco)"],
  avoid: ["Lagos Lowlight — Lagos Heat"],
};
const search = (user: string, extra: Partial<Parameters<typeof searchPerplexity>[0]> = {}) =>
  searchPerplexity({ system: "sys", user, schema: CANDIDATES_JSON_SCHEMA, schemaName: "dig_candidates", ...extra });

beforeAll(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_LATENCY", "0");
  vi.stubGlobal("fetch", () => Promise.reject(new Error("real network used in a test")));
  installMockMode();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.stubEnv("MOCK_FAIL", "");
  vi.stubEnv("PERPLEXITY_MODEL", "");
  vi.stubEnv("PERPLEXITY_API_KEY", "mock-perplexity-key");
  vi.stubEnv("PERPLEXITY_TIMEOUT_MS", "");
});

describe("searchPerplexity (mock api.perplexity.ai)", () => {
  it("chat completions: structured candidates for each angle, citations included", async () => {
    const searches = buildSearches(input);
    const answers = await Promise.all(searches.map((s) => search(s.user)));
    expect(answers[0]).toMatchObject({ api: "chat", model: "sonar-pro" });
    expect(answers[0].citations[0]).toMatch(/^https:\/\/www\.beatport\.com\/track\//);

    const lists = answers.map((a, i) => parseCandidates(a.data, searches[i].angle).candidates);
    expect(lists.map((l) => l.length)).toEqual(searches.map((s) => s.count));
    const merged = dedupeCandidates(lists);
    expect(merged.length).toBeLessThan(lists.flat().length);
    expect(merged.length).toBeGreaterThanOrEqual(60);

    // Wanted first in the edits search, the "don't suggest" track never, styles from the brief.
    expect(lists[0][0]).toMatchObject({ artist: "Amani Sol", title: "Umoya" });
    expect(lists.flat().some((c) => c.title === "Lagos Heat")).toBe(false);
    const genres = lists.flat().slice(0, 30).map((c) => c.genre);
    expect(genres.filter((g) => /afro|garage|2-step|deep|organic|bassline|funky/.test(g ?? "")).length).toBeGreaterThan(20);
    // Two wildcards and one track Spotify doesn't know per angle.
    expect(lists.map((l) => l.filter((c) => c.wildcard).length)).toEqual([2, 2, 2]);
    expect(lists.map((l) => l.filter((c) => !mockCatalogTrack(c.artist, c.title)).length)).toEqual([1, 1, 1]);
  });

  it("web readings vary so confidence varies", async () => {
    const [edits] = buildSearches({ ...input, settings: {} });
    const { candidates } = parseCandidates((await search(edits.user)).data, "edits");
    const exact = candidates.filter((c) => {
      const track = mockCatalogTrack(c.artist, c.title);
      return track && c.readings[0]?.bpm === track.bpm && c.readings[0]?.camelot === track.camelot.label;
    });
    expect(exact.length).toBeGreaterThan(candidates.length / 3);
    expect(exact.length).toBeLessThan(candidates.length);
    expect(candidates.some((c) => c.readings.length === 0)).toBe(true);
  });

  it("refill: more like the 🔥 tracks", async () => {
    const refill = buildRefillSearch({ ...input, seeds: ["Shy Margate — Pager"], count: 6 });
    const { candidates } = parseCandidates((await search(refill.user)).data, "refill");
    expect(candidates).toHaveLength(6);
    expect(candidates.filter((c) => /garage|2-step/.test(c.genre ?? "")).length).toBeGreaterThanOrEqual(3);
  });

  it("agent API for provider/model ids", async () => {
    vi.stubEnv("PERPLEXITY_MODEL", "perplexity/sonar");
    expect(perplexityApi()).toBe("agent");
    const [, underground] = buildSearches(input);
    const answer = await search(underground.user);
    expect(answer).toMatchObject({ api: "agent", model: "perplexity/sonar" });
    expect(answer.citations.length).toBeGreaterThan(0);
    expect(parseCandidates(answer.data, "underground").candidates).toHaveLength(underground.count);
  });

  it("errors: no key, rejected key, rate limit, server error, timeout", async () => {
    const code = (promise: Promise<unknown>) => promise.then(() => "ok", (err) => (err instanceof PerplexityError ? err.code : String(err)));
    const { user } = buildSearches(input)[0];

    vi.stubEnv("PERPLEXITY_API_KEY", "");
    expect(await code(search(user))).toBe("no_key");
    vi.stubEnv("PERPLEXITY_API_KEY", "mock-perplexity-key");

    vi.stubEnv("MOCK_FAIL", "perplexity:401");
    expect(await code(search(user))).toBe("no_key");
    vi.stubEnv("MOCK_FAIL", "perplexity:429");
    const started = Date.now();
    expect(await code(search(user))).toBe("rate_limited");
    expect(Date.now() - started).toBeGreaterThanOrEqual(1900); // two Retry-After: 1 waits
    // Then Perplexity cools down for its Retry-After: the next search is refused without a request.
    const coolingStarted = Date.now();
    expect(await code(search(user))).toBe("rate_limited");
    expect(Date.now() - coolingStarted).toBeLessThan(200);
    resetCooldowns();
    vi.stubEnv("MOCK_FAIL", "perplexity");
    expect(await code(search(user))).toBe("bad_response");
    vi.stubEnv("MOCK_FAIL", "perplexity:timeout");
    vi.stubEnv("PERPLEXITY_TIMEOUT_MS", "200");
    expect(await code(search(user))).toBe("timeout");
  }, 15_000);

  it("bad_response when the answer isn't JSON", async () => {
    vi.stubGlobal("fetch", async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: "Sorry, I can't help." } }] }), { status: 200 })
    );
    try {
      await expect(search("x")).rejects.toMatchObject({ code: "bad_response" });
    } finally {
      vi.unstubAllGlobals();
      vi.stubGlobal("fetch", () => Promise.reject(new Error("real network used in a test")));
      installMockMode();
    }
  });

  it("a body cut off after the headers is a timeout, not an unreadable answer", async () => {
    vi.stubGlobal("fetch", async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"choices": [{"message": {"content": "{\\"tra'));
            controller.error(new TypeError("terminated"));
          },
        }),
        { status: 200 }
      )
    );
    try {
      await expect(search("x")).rejects.toMatchObject({ code: "timeout", message: "Perplexity network error" });
      // The caller's own abort while reading still comes through as the abort.
      const caller = new AbortController();
      vi.stubGlobal("fetch", async () => {
        caller.abort();
        return new Response(new ReadableStream({ start: (c) => c.error(new DOMException("The operation was aborted.", "AbortError")) }), { status: 200 });
      });
      await expect(search("x", { signal: caller.signal })).rejects.toMatchObject({ name: "AbortError" });
    } finally {
      vi.unstubAllGlobals();
      vi.stubGlobal("fetch", () => Promise.reject(new Error("real network used in a test")));
      installMockMode();
    }
  });

  it("reads JSON wrapped in a <think> block and code fences", async () => {
    vi.stubGlobal("fetch", async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: '<think>hmm</think>\n```json\n{"tracks":[]}\n```' } }], citations: ["https://a"] }), { status: 200 })
    );
    try {
      expect(await search("x")).toMatchObject({ data: { tracks: [] }, citations: ["https://a"] });
    } finally {
      vi.unstubAllGlobals();
      vi.stubGlobal("fetch", () => Promise.reject(new Error("real network used in a test")));
      installMockMode();
    }
  });
});
