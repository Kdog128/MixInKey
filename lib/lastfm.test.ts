import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchLastFmArtistTopTracks,
  fetchLastFmSimilarArtists,
  fetchLastFmSimilarTracks,
  fetchLastFmTrackGenres,
} from "@/lib/lastfm";

const fetchMock = vi.fn<typeof fetch>();
const requested = () => fetchMock.mock.calls.map(([url]) => new URL(String(url)).searchParams);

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

const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });

describe("fetchLastFmSimilarTracks", () => {
  it("sends a normalized title, the lead artist and autocorrect=1", async () => {
    fetchMock.mockResolvedValue(json({ similartracks: { track: [] } }));
    await fetchLastFmSimilarTracks("DON’T BELIEVE IT - Extended Mix", "John Summit, Absolutely", 30);

    const [params] = requested();
    expect(params.get("method")).toBe("track.getsimilar");
    expect(params.get("track")).toBe("DON'T BELIEVE IT");
    expect(params.get("artist")).toBe("John Summit");
    expect(params.get("autocorrect")).toBe("1");
    expect(params.get("limit")).toBe("30");
  });

  it("parses single and list responses with match scores", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ similartracks: { track: [{ name: "A", artist: { name: "X" }, match: "0.5" }, { name: "" }] } })
    );
    expect(await fetchLastFmSimilarTracks("t", "a")).toEqual([{ name: "A", artist: "X", match: 0.5 }]);

    fetchMock.mockResolvedValueOnce(json({ similartracks: { track: { name: "B", artist: "Y" } } }));
    expect(await fetchLastFmSimilarTracks("t", "a")).toEqual([{ name: "B", artist: "Y" }]);
  });

  it("returns [] on API errors, HTTP errors, network errors and a missing key", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 6, message: "Track not found" }));
    expect(await fetchLastFmSimilarTracks("t", "a")).toEqual([]);

    fetchMock.mockResolvedValueOnce(new Response("", { status: 500 }));
    expect(await fetchLastFmSimilarTracks("t", "a")).toEqual([]);

    vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    expect(await fetchLastFmSimilarTracks("t", "a")).toEqual([]);

    vi.stubEnv("LASTFM_API_KEY", "");
    expect(await fetchLastFmSimilarTracks("t", "a")).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe("fetchLastFmSimilarArtists / fetchLastFmArtistTopTracks", () => {
  it("call artist.getsimilar and artist.gettoptracks with autocorrect", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ similarartists: { artist: [{ name: "Dom", match: "0.9" }] } }))
      .mockResolvedValueOnce(json({ toptracks: { track: [{ name: "Hit", artist: { name: "Dom" } }] } }));

    expect(await fetchLastFmSimilarArtists("John Summit, Absolutely", 8)).toEqual([{ name: "Dom", match: 0.9 }]);
    expect(await fetchLastFmArtistTopTracks("Dom", 3)).toEqual([{ name: "Hit", artist: "Dom" }]);

    const [similar, top] = requested();
    expect(similar.get("method")).toBe("artist.getsimilar");
    expect(similar.get("artist")).toBe("John Summit");
    expect(top.get("method")).toBe("artist.gettoptracks");
    expect(top.get("limit")).toBe("3");
    expect([similar, top].every((p) => p.get("autocorrect") === "1")).toBe(true);
  });
});

describe("fetchLastFmTrackGenres", () => {
  const tags = (...names: string[]) => json({ artist: { tags: { tag: names.map((name) => ({ name })) } } });

  it("looks up every credited artist for a DJ-mix segment", async () => {
    fetchMock.mockImplementation(async (url) => {
      const artist = new URL(String(url)).searchParams.get("artist");
      return artist === "Hot Since 82" ? tags("tech house", "seen live") : tags("house", "tech house");
    });

    const genres = await fetchLastFmTrackGenres(
      "Witch Doctor (Hot Since 82 Remix) / U Won’t C Me (Accapella) - Mixed",
      "John Summit, Nic Fanciulli, Mystic Bill, Hot Since 82"
    );
    expect(requested().map((p) => p.get("artist"))).toEqual([
      "John Summit",
      "Nic Fanciulli",
      "Mystic Bill",
      "Hot Since 82",
    ]);
    expect(genres).toEqual(["house", "tech house"]);
  });

  it("uses only the lead artist when it has tags", async () => {
    fetchMock.mockResolvedValue(tags("tech house"));
    expect(await fetchLastFmTrackGenres("DON’T BELIEVE IT", "John Summit, Absolutely")).toEqual(["tech house"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to the other credits when the lead artist has no tags", async () => {
    fetchMock.mockResolvedValueOnce(tags()).mockResolvedValueOnce(tags("garage"));
    expect(await fetchLastFmTrackGenres("Song", "Unknown Act, Known Act")).toEqual(["garage"]);
    expect(requested().map((p) => p.get("artist"))).toEqual(["Unknown Act", "Known Act"]);
  });
});
