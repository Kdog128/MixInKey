import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDeezerPlaylistTracks, searchDeezerPlaylists } from "@/lib/recs/deezer-playlists";

const fetchMock = vi.fn<typeof fetch>();
const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("searchDeezerPlaylists", () => {
  it("keeps user-made playlists of a useful size", async () => {
    fetchMock.mockResolvedValue(
      json({
        data: [
          { id: 1, title: "Tech House Weekly", nb_tracks: 40, user: { name: "marta" } },
          { id: 2, title: "Hits", nb_tracks: 60, user: { name: "Deezer Dance Editor" } },
          { id: 3, title: "Everything", nb_tracks: 5000, user: { name: "hoarder" } },
          { id: 4, title: "Two songs", nb_tracks: 2, user: { name: "x" } },
        ],
      })
    );
    expect(await searchDeezerPlaylists("don't believe it john summit")).toEqual([
      { id: "1", name: "Tech House Weekly", owner: "marta" },
    ]);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "https://api.deezer.com/search/playlist?q=don%27t+believe+it+john+summit&limit=10"
    );
  });

  it("pauses after a quota error instead of hammering the API", async () => {
    fetchMock.mockResolvedValue(json({ error: { code: 4, message: "Quota limit exceeded" } }));
    expect(await searchDeezerPlaylists("a")).toBeNull();
    expect(await searchDeezerPlaylists("b")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("getDeezerPlaylistTracks", () => {
  it("returns tracks in order", async () => {
    vi.useFakeTimers({ now: Date.now() + 10_000, toFake: ["Date"] });
    fetchMock.mockResolvedValue(
      json({ data: [{ title: "Song", artist: { name: "A" } }, { title: "", artist: { name: "B" } }, { title: "Other", artist: { name: "C" } }] })
    );
    expect(await getDeezerPlaylistTracks("1")).toEqual([
      { title: "Song", artist: "A" },
      { title: "Other", artist: "C" },
    ]);
  });
});
