import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TRACK_1, TRACK_2 } from "@/lib/recs/mock/fixtures";
import { toSpotifyApiTrack } from "@/lib/recs/mock/providers";
import {
  SPOTIFY_SEARCH_CONCURRENCY,
  getSpotifyPlaylistTracks,
  getUserPlaylists,
  pickSearchMatch,
  searchSpotifyPlaylists,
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

  it("puts the recording asked for first: a remix searched for is the remix, not the original", () => {
    const original = { ...TRACK_2, id: "original", name: "Late Checkout (Original Mix)" };
    const dub = { ...TRACK_2, id: "dub", name: "Late Checkout (Dub Remix)" };
    const both = [original, dub].map(toSpotifyApiTrack);
    expect(pickSearchMatch(both, "John Summit", "Late Checkout (Dub Remix)")?.id).toBe("dub");
    expect(pickSearchMatch(both, "John Summit", "Late Checkout")?.id).toBe("original");
    expect(pickSearchMatch(both, "John Summit")?.id).toBe("original");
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

describe("shared guard", () => {
  it("skips calls over the rolling budget instead of queueing them", async () => {
    vi.stubEnv("SPOTIFY_RECS_BUDGET", "3");
    resetSpotifySearchState();
    fetchMock.mockImplementation(async () => items());
    await Promise.all(Array.from({ length: 5 }, (_, i) => searchSpotifyTrack(`Song ${i}`, "Artist")));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    vi.unstubAllEnvs();
  });
});

describe("playlists", () => {
  const ok = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });

  it("searches public playlists, dropping null entries and Spotify-owned editorial lists", async () => {
    fetchMock.mockResolvedValue(
      ok({
        playlists: {
          items: [
            null,
            { id: "p1", name: "Tech House Weekly", owner: { id: "marta", display_name: "marta" } },
            { id: "p2", name: "Hot Hits", owner: { id: "spotify", display_name: "Spotify" } },
          ],
        },
      })
    );
    expect(await searchSpotifyPlaylists("don't believe it")).toEqual([
      { id: "p1", name: "Tech House Weekly", owner: "marta", readable: false },
    ]);
    const params = new URL(String(fetchMock.mock.calls[0][0])).searchParams;
    expect(params.get("type")).toBe("playlist");
    expect(params.get("limit")).toBe("10");
  });

  it("reads /items (new `item` or deprecated `track` field) and reports refusals as forbidden", async () => {
    fetchMock.mockResolvedValueOnce(
      ok({ items: [{ item: toSpotifyApiTrack(TRACK_2) }, { track: toSpotifyApiTrack(TRACK_1) }, { item: null }] })
    );
    const tracks = await getSpotifyPlaylistTracks("p1");
    expect(Array.isArray(tracks) && tracks.map((t) => t.id)).toEqual([TRACK_2.id, TRACK_1.id]);
    expect(String(fetchMock.mock.calls[0][0])).toContain("/v1/playlists/p1/items?");

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect(await getSpotifyPlaylistTracks("p2")).toBe("forbidden");
  });

  it("lists the DJ's playlists with their token and marks owned/collaborative ones readable", async () => {
    fetchMock.mockImplementation(async (url) =>
      String(url).endsWith("/me")
        ? ok({ id: "dj" })
        : ok({
            items: [
              { id: "mine", name: "Closing sets", owner: { id: "dj" } },
              { id: "collab", name: "B2B", collaborative: true, owner: { id: "friend" } },
              { id: "followed", name: "Someone's", owner: { id: "x" } },
            ],
          })
    );
    const playlists = await getUserPlaylists("user-token");
    expect(playlists?.map((p) => [p.id, p.readable])).toEqual([
      ["mine", true],
      ["collab", true],
      ["followed", false],
    ]);
    const headers = fetchMock.mock.calls.map(([, init]) => (init?.headers as Record<string, string>).Authorization);
    expect(headers).toEqual(["Bearer user-token", "Bearer user-token"]);
  });

  it("returns null without the playlist scope", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 403 }));
    expect(await getUserPlaylists("old-token")).toBeNull();
  });
});
