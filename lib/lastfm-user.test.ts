import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backoffClock, resetCooldowns } from "@/lib/http/backoff";
import { fetchLastfmTopArtists, parseTopArtists } from "@/lib/lastfm-user";

const fetchMock = vi.fn<typeof fetch>();
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const artist = (name: string, rank: number, playcount = "10") => ({ name, playcount, "@attr": { rank: String(rank) }, url: "", mbid: "" });

beforeEach(() => {
  vi.stubEnv("LASTFM_API_KEY", "test-key");
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("parseTopArtists", () => {
  it("reads one-or-many artists, string numbers and @attr, in rank order", () => {
    expect(
      parseTopArtists({ topartists: { artist: [artist("B", 2, "7"), artist(" A ", 1, "12"), { name: "" }], "@attr": { user: "DJKyn", page: "1" } } })
    ).toEqual({ user: "DJKyn", artists: [{ name: "A", playcount: 12, rank: 1 }, { name: "B", playcount: 7, rank: 2 }] });
    expect(parseTopArtists({ topartists: { artist: { name: "Solo", playcount: 3 } } })).toEqual({ user: null, artists: [{ name: "Solo", playcount: 3, rank: 1 }] });
    expect(parseTopArtists({ topartists: { artist: [], "@attr": { user: "x" } } }).artists).toEqual([]);
    expect(parseTopArtists(null)).toEqual({ user: null, artists: [] });
  });
});

describe("fetchLastfmTopArtists", () => {
  it("asks user.gettopartists for the period and tags the first eight artists", async () => {
    const names = Array.from({ length: 14 }, (_, i) => `Artist ${i + 1}`);
    fetchMock.mockImplementation(async (input) => {
      const params = new URL(String(input)).searchParams;
      if (params.get("method") === "user.gettopartists") return json({ topartists: { artist: names.map((n, i) => artist(n, i + 1)), "@attr": { user: "djkyn" } } });
      return json({ artist: { tags: { tag: [{ name: `${params.get("artist")} tag` }] } } });
    });
    const result = await fetchLastfmTopArtists("djkyn", "6month");
    const [top] = fetchMock.mock.calls.map(([url]) => new URL(String(url)).searchParams);
    expect(Object.fromEntries(top)).toMatchObject({ method: "user.gettopartists", user: "djkyn", period: "6month", limit: "12", format: "json" });
    expect(result.ok && result.artists).toHaveLength(12);
    expect(result.ok && result.artists[0]).toEqual({ name: "Artist 1", playcount: 10, rank: 1, genres: ["Artist 1 tag"] });
    expect(result.ok && result.artists[8].genres).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(9);
  });

  it("maps a missing key, an unknown user and other failures to ready messages", async () => {
    vi.stubEnv("LASTFM_API_KEY", "");
    expect(await fetchLastfmTopArtists("djkyn", "overall")).toMatchObject({ ok: false, error: "no_key" });
    expect(fetchMock).not.toHaveBeenCalled();

    vi.stubEnv("LASTFM_API_KEY", "test-key");
    fetchMock.mockResolvedValueOnce(json({ error: 6, message: "User not found" }, 404));
    expect(await fetchLastfmTopArtists("ghost", "overall")).toEqual({ ok: false, error: "not_found", message: "There’s no Last.fm user called “ghost”." });
    fetchMock.mockResolvedValueOnce(json({ error: 10, message: "Invalid API key" }, 403));
    expect(await fetchLastfmTopArtists("djkyn", "overall")).toMatchObject({ ok: false, error: "no_key" });
    // A 429 is retried (3 calls, backoff waits skipped here), then Last.fm cools down: the next lookup doesn't call out.
    vi.spyOn(backoffClock, "sleep").mockResolvedValue();
    fetchMock.mockClear();
    fetchMock.mockImplementation(async () => json({ error: 29, message: "Rate Limit Exceeded" }, 429));
    expect(await fetchLastfmTopArtists("djkyn", "overall")).toMatchObject({ ok: false, error: "failed", message: expect.stringContaining("rate-limiting") });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(await fetchLastfmTopArtists("djkyn", "overall")).toMatchObject({ ok: false, error: "failed", message: expect.stringContaining("rate-limiting") });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    resetCooldowns();
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(new Response("<html>", { status: 502 }));
    expect(await fetchLastfmTopArtists("djkyn", "overall")).toMatchObject({ ok: false, error: "failed", message: expect.stringContaining("502") });
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect(await fetchLastfmTopArtists("djkyn", "overall")).toEqual({ ok: false, error: "failed", message: "Couldn’t reach Last.fm. Try again later." });
  });
});
