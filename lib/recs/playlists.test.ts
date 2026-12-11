import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  COOCCURRENCE_WINDOW,
  rankCooccurrence,
  resetPlaylistScanState,
  scanOwnPlaylists,
  scanPublicPlaylists,
  type ScannedPlaylist,
} from "@/lib/recs/playlists";
import { resetScanCache } from "@/lib/recs/scan-cache";
import type { SpotifyTrackResult } from "@/lib/spotify-track";

const spotify = vi.hoisted(() => ({
  searchSpotifyPlaylists: vi.fn(),
  getSpotifyPlaylistTracks: vi.fn(),
  getUserPlaylists: vi.fn(),
}));
const deezer = vi.hoisted(() => ({ searchDeezerPlaylists: vi.fn(), getDeezerPlaylistTracks: vi.fn() }));
vi.mock("@/lib/recs/spotify", () => spotify);
vi.mock("@/lib/recs/deezer-playlists", () => deezer);

const SEED = { title: "DON’T BELIEVE IT", artist: "John Summit, Absolutely" };

function playlist(id: string, titles: string[], source: ScannedPlaylist["source"] = "deezer"): ScannedPlaylist {
  return {
    id,
    source,
    name: `Playlist ${id}`,
    tracks: titles.map((t) => (t === "SEED" ? { title: "Don't Believe It (Extended Mix)", artist: "John Summit" } : { title: t, artist: `${t} Artist` })),
  };
}

describe("rankCooccurrence", () => {
  it("scores closeness, adds a bonus for directly after, and counts each playlist once", () => {
    const ranked = rankCooccurrence(
      [playlist("a", ["Before", "SEED", "After", "Two Away"]), playlist("b", ["SEED", "After"]), playlist("b", ["SEED", "After"])],
      [SEED]
    );
    expect(ranked.map((t) => [t.title, t.score, t.playlists, t.after])).toEqual([
      ["After", 3, 2, 2],
      ["Before", 1, 1, 0],
      ["Two Away", 0.5, 1, 0],
    ]);
    expect(ranked[0].strength).toBeCloseTo(1 - Math.exp(-1.5));
    expect(ranked[0].example).toBe("Playlist a");
  });

  it("ignores tracks outside the window and the seed's other versions", () => {
    const far = Array.from({ length: COOCCURRENCE_WINDOW + 1 }, (_, i) => `Filler ${i}`);
    const ranked = rankCooccurrence([playlist("a", ["SEED", ...far, "DON'T BELIEVE IT - Radio Edit"])], [SEED]);
    expect(ranked.map((t) => t.title)).not.toContain(`Filler ${COOCCURRENCE_WINDOW}`);
    expect(ranked.map((t) => t.title)).not.toContain("DON'T BELIEVE IT - Radio Edit");
  });

  it("anchors on the seed's artists, at lower weight, when a playlist lacks the seed", () => {
    const withArtist: ScannedPlaylist = {
      id: "c",
      source: "deezer",
      name: "John Summit essentials",
      tracks: [{ title: "Other Song", artist: "John Summit" }, { title: "Neighbour", artist: "Somebody" }],
    };
    const [neighbour] = rankCooccurrence([withArtist], [SEED], { anchorArtists: ["John Summit"] });
    expect(neighbour).toMatchObject({ title: "Neighbour", anchor: "artist", score: 0.35 + 0.35 * 0.5 });
  });

  it("weights the DJ's own playlists double and flags them", () => {
    const [own] = rankCooccurrence([playlist("o", ["SEED", "Mine"], "own")], [SEED]);
    expect(own).toMatchObject({ title: "Mine", own: true, score: 3 });
  });

  it("matches the seed by Spotify id", () => {
    const track = { id: "sp1", name: "Retitled", artist: "X" } as SpotifyTrackResult;
    const ranked = rankCooccurrence(
      [{ id: "s", source: "spotify", name: "s", tracks: [{ title: "Retitled", artist: "X", spotify: track }, { title: "Next", artist: "Y" }] }],
      [{ ...SEED, spotify_id: "sp1" }]
    );
    expect(ranked.map((t) => t.title)).toEqual(["Next"]);
  });
});

const track = (id: string, name: string) =>
  ({ id, name, artist: "A", image: null, album: "", artist_id: null, preview_url: null, duration_ms: 0, popularity: 0, explicit: false, release_date: null, isrc: null }) as SpotifyTrackResult;

describe("scanPublicPlaylists", () => {
  beforeEach(() => {
    resetScanCache();
    resetPlaylistScanState();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.resetAllMocks();
    vi.restoreAllMocks();
  });

  it("uses Spotify playlists when the app may read them", async () => {
    spotify.searchSpotifyPlaylists.mockResolvedValue([{ id: "p1", name: "Spot", owner: "u", readable: false }]);
    spotify.getSpotifyPlaylistTracks.mockResolvedValue([track("t1", "Song")]);

    const [found] = await scanPublicPlaylists("Song A");
    expect(found).toMatchObject({ id: "p1", source: "spotify", tracks: [{ title: "Song", spotify: { id: "t1" } }] });
    expect(deezer.searchDeezerPlaylists).not.toHaveBeenCalled();
  });

  it("switches to Deezer when Spotify refuses playlist contents, and stays switched", async () => {
    spotify.searchSpotifyPlaylists.mockResolvedValue([{ id: "p1", name: "Spot", owner: "u", readable: false }]);
    spotify.getSpotifyPlaylistTracks.mockResolvedValue("forbidden");
    deezer.searchDeezerPlaylists.mockResolvedValue([{ id: "d1", name: "Dz", owner: "v" }]);
    deezer.getDeezerPlaylistTracks.mockResolvedValue([{ title: "Song", artist: "A" }]);

    expect(await scanPublicPlaylists("Song A")).toEqual([
      { id: "d1", source: "deezer", name: "Dz", tracks: [{ title: "Song", artist: "A" }] },
    ]);
    await scanPublicPlaylists("Other query");
    expect(spotify.searchSpotifyPlaylists).toHaveBeenCalledTimes(1);
  });

  it("caches searches and playlist contents", async () => {
    spotify.searchSpotifyPlaylists.mockResolvedValue(null);
    deezer.searchDeezerPlaylists.mockResolvedValue([{ id: "d1", name: "Dz", owner: "v" }]);
    deezer.getDeezerPlaylistTracks.mockResolvedValue([{ title: "Song", artist: "A" }]);

    await scanPublicPlaylists("Song A");
    await scanPublicPlaylists("song a");
    expect(deezer.searchDeezerPlaylists).toHaveBeenCalledTimes(1);
    expect(deezer.getDeezerPlaylistTracks).toHaveBeenCalledTimes(1);
  });
});

describe("scanOwnPlaylists", () => {
  beforeEach(() => resetPlaylistScanState());
  afterEach(() => vi.resetAllMocks());

  it("reads only playlists the DJ owns or collaborates on, and memoizes per token", async () => {
    spotify.getUserPlaylists.mockResolvedValue([
      { id: "mine", name: "Closing sets", owner: "me", readable: true },
      { id: "followed", name: "Someone else's", owner: "x", readable: false },
    ]);
    spotify.getSpotifyPlaylistTracks.mockResolvedValue([track("t1", "Song")]);

    const playlists = await scanOwnPlaylists("token");
    await scanOwnPlaylists("token");
    expect(playlists?.map((p) => [p.id, p.source])).toEqual([["mine", "own"]]);
    expect(spotify.getSpotifyPlaylistTracks).toHaveBeenCalledWith("mine", { userToken: "token" });
    expect(spotify.getUserPlaylists).toHaveBeenCalledTimes(1);
  });

  it("doesn't memoize a scan where a playlist read failed", async () => {
    spotify.getUserPlaylists.mockResolvedValue([
      { id: "a", name: "A", owner: "me", readable: true },
      { id: "b", name: "B", owner: "me", readable: true },
    ]);
    spotify.getSpotifyPlaylistTracks.mockResolvedValueOnce([track("t1", "Song")]).mockResolvedValueOnce(null);
    expect((await scanOwnPlaylists("token"))?.map((p) => p.id)).toEqual(["a"]);

    spotify.getSpotifyPlaylistTracks.mockResolvedValue([track("t2", "Other")]);
    expect((await scanOwnPlaylists("token"))?.map((p) => p.id)).toEqual(["a", "b"]);
  });

  it("returns null when the token can't list playlists (missing scope)", async () => {
    spotify.getUserPlaylists.mockResolvedValue(null);
    expect(await scanOwnPlaylists("old-token")).toBeNull();
  });
});
