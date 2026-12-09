import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TRACK_1, TRACK_2 } from "@/lib/recs/mock/fixtures";
import { toSpotifyApiTrack } from "@/lib/recs/mock/providers";
import {
  SPOTIFY_SEARCH_CONCURRENCY,
  pickSearchMatch,
  resetSpotifySearchState,
  searchSpotifyTrack,
  spotifyCoolingDown,
} from "@/lib/recs/spotify";

vi.mock("@/lib/spotify-auth", () => ({ getSpotifyToken: async () => "token" }));

const fetchMock = vi.fn<typeof fetch>();
const items = (...tracks: Array<typeof TRACK_1>) =>
  new Response(JSON.stringify({ tracks: { items: tracks.map(toSpotifyApiTrack) } }), { status: 200 });

beforeEach(() => {
  resetSpotifySearchState();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("pickSearchMatch", () => {
  it("requires the lead artist and prefers the original over a DJ-mix segment", () => {
    const original = { ...TRACK_2, id: "original", name: "Witch Doctor", album: "Witch Doctor" };
    const picked = pickSearchMatch([TRACK_1, original].map(toSpotifyApiTrack), "John Summit");
    expect(picked?.id).toBe("original");
    expect(pickSearchMatch([toSpotifyApiTrack(TRACK_2)], "Somebody Else")).toBeNull();
  });
});

describe("searchSpotifyTrack", () => {
  it("queries the cleaned title and lead artist, and memoizes the result", async () => {
    fetchMock.mockResolvedValue(items(TRACK_2));

    const first = await searchSpotifyTrack("DON’T BELIEVE IT - Extended Mix", "John Summit, Absolutely");
    const again = await searchSpotifyTrack("Don't Believe It", "john summit");

    expect(first?.id).toBe(TRACK_2.id);
    expect(again?.id).toBe(TRACK_2.id);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const q = new URL(String(fetchMock.mock.calls[0][0])).searchParams.get("q");
    expect(q).toBe("track:DON'T BELIEVE IT artist:John Summit");
  });

  it(`keeps at most ${SPOTIFY_SEARCH_CONCURRENCY} searches in flight`, async () => {
    let active = 0;
    let peak = 0;
    fetchMock.mockImplementation(async () => {
      peak = Math.max(peak, ++active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active--;
      return items();
    });

    await Promise.all(Array.from({ length: 40 }, (_, i) => searchSpotifyTrack(`Song ${i}`, "Artist")));
    expect(peak).toBe(SPOTIFY_SEARCH_CONCURRENCY);
    expect(fetchMock).toHaveBeenCalledTimes(40);
  });

  it("backs off after a long 429 and skips further searches during the cooldown", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 429, headers: { "retry-after": "30" } }));

    expect(await searchSpotifyTrack("Song", "Artist")).toBeNull();
    expect(spotifyCoolingDown()).toBe(true);
    expect(await searchSpotifyTrack("Other Song", "Artist")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("doesn't memoize failures", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 })).mockResolvedValueOnce(items(TRACK_2));
    expect(await searchSpotifyTrack("Don't Believe It", "John Summit")).toBeNull();
    expect((await searchSpotifyTrack("Don't Believe It", "John Summit"))?.id).toBe(TRACK_2.id);
  });
});
