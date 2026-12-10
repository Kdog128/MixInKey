import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { liveProviders, resetNewReleaseState } from "@/lib/recs/providers";
import { spotifyGet } from "@/lib/recs/spotify";

vi.mock("@/lib/recs/spotify", async (load) => ({ ...(await load<typeof import("@/lib/recs/spotify")>()), spotifyGet: vi.fn() }));

const album = (id: string, artist: string) => ({ id, artists: [{ name: artist }] });
const albumTracks = (id: string) => ({ name: `Album ${id}`, release_date: "2026-12-07", tracks: { items: [{ id: `${id}-t1`, name: `Track of ${id}`, artists: [{ id: "a", name: "Nova Rae" }], duration_ms: 1 }] } });

/** Spotify, answering the feed with `feed` and album searches from `byArtist`. */
function spotify(feed: { ok: true; data: unknown } | { ok: false; status: number | "skipped" }, byArtist: Record<string, ReturnType<typeof album>[]> = {}) {
  vi.mocked(spotifyGet).mockImplementation(async (path: string, params: Record<string, string> = {}) => {
    if (path === "/browse/new-releases") return feed as never;
    if (path === "/search") {
      const artist = /artist:"([^"]+)"/.exec(params.q)?.[1] ?? "";
      return { ok: true, data: { albums: { items: byArtist[artist] ?? [] } } } as never;
    }
    return { ok: true, data: albumTracks(path.split("/").pop()!) } as never;
  });
}
const calls = (path: string) => vi.mocked(spotifyGet).mock.calls.filter(([p]) => p === path);

beforeEach(() => resetNewReleaseState());
afterEach(() => vi.resetAllMocks());

describe("liveProviders.newReleases", () => {
  it("reads the new-releases feed where the app can, keeping the artists asked for", async () => {
    spotify({ ok: true, data: { albums: { items: [album("x1", "Nova Rae"), album("x2", "Someone Else")] } } });
    const tracks = await liveProviders.newReleases(["John Summit", "Nova Rae"]);
    expect(tracks.map((t) => t.id)).toEqual(["x1-t1"]);
    expect(calls("/search")).toHaveLength(0);
  });

  it("on the Personal tier (feed gone), searches each artist's new albums instead", async () => {
    spotify({ ok: false, status: 403 }, { "Nova Rae": [album("n1", "Nova Rae"), album("n2", "Nova Rae Tribute Band")] });
    const artists = ["John Summit", "Absolutely", "Nova Rae", "Mara Vey", "Duskline", "Kilo Harbor"];
    const tracks = await liveProviders.newReleases(artists);
    expect(tracks.map((t) => t.id)).toEqual(["n1-t1"]);
    // The first four artists only, one album search each, at the Personal tier's 10.
    expect(calls("/search").map(([, p]) => p)).toEqual(
      artists.slice(0, 4).map((a) => expect.objectContaining({ q: `artist:"${a}" tag:new`, type: "album", limit: "10" }))
    );

    // Next request: the feed isn't asked again for a day, and the searches are remembered.
    await liveProviders.newReleases(artists);
    expect(calls("/browse/new-releases")).toHaveLength(1);
    expect(calls("/search")).toHaveLength(4);
  });

  it("falls back for one request when the feed fails for a passing reason, and asks it again next time", async () => {
    spotify({ ok: false, status: "skipped" }, { "Nova Rae": [album("n1", "Nova Rae")] });
    expect((await liveProviders.newReleases(["Nova Rae"])).map((t) => t.id)).toEqual(["n1-t1"]);
    await liveProviders.newReleases(["Nova Rae"]);
    expect(calls("/browse/new-releases")).toHaveLength(2);
  });
});
