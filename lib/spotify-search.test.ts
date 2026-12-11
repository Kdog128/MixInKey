import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MOCK_PROVIDERS } from "@/lib/mock/providers";
import { installMockMode } from "@/lib/mock/install";
import { searchCacheKey, searchTracks } from "@/lib/spotify-search";

const spotify = MOCK_PROVIDERS.find((p) => p.name === "spotify")!;

beforeAll(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_LATENCY", "0");
  vi.stubGlobal("fetch", () => Promise.reject(new Error("real network used in a test")));
  installMockMode();
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => vi.stubEnv("MOCK_FAIL", ""));

describe("searchTracks", () => {
  it("asks Spotify once per query: repeats (any case/spacing) and concurrent duplicates share the answer", async () => {
    const calls = vi.spyOn(spotify, "handle");
    const [a, b] = await Promise.all([searchTracks("Low Tide"), searchTracks("low  tide")]);
    expect(a.tracks.length).toBeGreaterThan(0);
    expect(b.tracks).toEqual(a.tracks);
    const searches = () => calls.mock.calls.filter(([req]) => req.url.pathname === "/v1/search").length;
    expect(searches()).toBe(1);
    expect((await searchTracks("LOW TIDE ")).cached).toBe(true);
    expect(searches()).toBe(1);
  });

  it("caches an iTunes fallback too, under the same key", async () => {
    vi.stubEnv("MOCK_FAIL", "spotify:429");
    const first = await searchTracks("umoya");
    expect(first).toMatchObject({ source: "itunes", cached: false });
    expect(await searchTracks("Umoya")).toMatchObject({ source: "itunes", cached: true });
  });

  it("keys by market and normalized text", () => {
    expect(searchCacheKey("  Low   Tide ", "US")).toBe(searchCacheKey("low tide", "US"));
    expect(searchCacheKey("low tide", "GB")).not.toBe(searchCacheKey("low tide", "US"));
  });
});
