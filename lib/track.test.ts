import { describe, expect, it } from "vitest";
import { metadataToTrackResult } from "@/lib/compatibility-pair";
import type { FavoriteTrack } from "@/lib/favorites";
import { emptyTrack, normalizeTrack, toTrackResult, trackKey, type Track, type TrackResult } from "@/lib/track";

/** `normalizeTrack` that must succeed. */
function norm(raw: Record<string, unknown>): Track {
  const track = normalizeTrack(raw);
  if (!track) throw new Error("expected a track");
  return track;
}

const SPOTIFY_RESULT: TrackResult = {
  id: "4uLU6hMCjMI75M1A2tKUQC",
  name: "Hold the Light - Extended Mix",
  artist: "Mara Vance, Kito Bell",
  artist_id: "1xU8B4r1VkJ6rG0b6gqLqv",
  album: "Hold the Light",
  image: "https://i.scdn.co/image/ab67616d00001e02",
  preview_url: null,
  duration_ms: 362000,
  popularity: 41,
  explicit: false,
  release_date: "2024-05-17",
  isrc: "GBKPL2400123",
};

/** An iTunes search-fallback result (`app/api/spotify/search/route.ts`). */
const ITUNES_RESULT: TrackResult = {
  id: "1440833098",
  spotify_id: null,
  name: "Rue de la Nuit",
  artist: "Lune Rouge",
  artist_id: null,
  album: "Nocturnes",
  image: "https://is1-ssl.mzstatic.com/image/640x640bb.jpg",
  preview_url: null,
  duration_ms: 401000,
  popularity: 0,
  explicit: false,
  release_date: null,
  isrc: null,
};

describe("normalizeTrack: what it rejects", () => {
  it.each([null, undefined, "x", 128, [], [{ name: "x" }]])("%j is not a track", (raw) => {
    expect(normalizeTrack(raw)).toBeNull();
  });

  it("needs a title or an id", () => {
    expect(normalizeTrack({})).toBeNull();
    expect(normalizeTrack({ artist: "Someone", bpm: 124 })).toBeNull();
    expect(normalizeTrack({ name: "   ", spotify_id: " " })).toBeNull();
    expect(normalizeTrack({ title: "Untitled" })?.spotify_id).toBeNull();
    expect(normalizeTrack({ spotify_id: "abc" })?.title).toBe("");
  });
});

describe("normalizeTrack: ids", () => {
  it("prefers spotify_id, then a search result's id", () => {
    expect(norm({ spotify_id: "s1", id: "i1", name: "x" }).spotify_id).toBe("s1");
    expect(norm({ id: "i1", name: "x" }).spotify_id).toBe("i1");
    expect(norm({ spotify_id: "  ", id: "i1", name: "x" }).spotify_id).toBe("i1");
  });

  it("keys an iTunes fallback result by its iTunes id, as stored sets always have", () => {
    expect(norm({ ...ITUNES_RESULT }).spotify_id).toBe("1440833098");
  });

  it("ignores a DB row uuid in id", () => {
    const row = { id: "6f9a3c1e-2b7d-4e8a-9c41-0d5e7f3a1b2c", title: "Night Garden", spotify_id: null };
    expect(norm(row).spotify_id).toBeNull();
    expect(norm({ ...row, spotify_id: "s1" }).spotify_id).toBe("s1");
  });

  it("ignores non-string ids (Krate's integer row ids)", () => {
    expect(norm({ id: 17, title: "x" }).spotify_id).toBeNull();
  });

  it("trims ids", () => {
    expect(norm({ spotify_id: " s1 " }).spotify_id).toBe("s1");
  });
});

describe("normalizeTrack: text fields", () => {
  it("reads title from title, then name", () => {
    expect(norm({ title: "T", name: "N" }).title).toBe("T");
    expect(norm({ name: " N " }).title).toBe("N");
  });

  it("reads artist from a string or an artists list", () => {
    expect(norm({ name: "x", artist: "A, B" }).artist).toBe("A, B");
    expect(norm({ name: "x", artists: ["A", " B ", ""] }).artist).toBe("A, B");
    expect(norm({ name: "x", artists: [{ id: "1", name: "A" }, { name: "B" }] }).artist).toBe("A, B");
    expect(norm({ name: "x" }).artist).toBe("");
  });

  it("reads album from a string or a Spotify album object", () => {
    expect(norm({ name: "x", album: "LP" }).album).toBe("LP");
    expect(norm({ name: "x", album: { name: "LP", images: [] } }).album).toBe("LP");
    expect(norm({ name: "x" }).album).toBe("");
  });

  it("keeps Krate's mix credit", () => {
    expect(norm({ title: "x", mix: "A-Trak Remix" }).mix).toBe("A-Trak Remix");
    expect(norm({ title: "x", mix: "" }).mix).toBeNull();
  });

  it("reads artwork from image, then artwork_url, then artwork, skipping blanks", () => {
    expect(norm({ name: "x", image: "a", artwork_url: "b" }).artwork_url).toBe("a");
    expect(norm({ name: "x", image: "  ", artwork_url: " b " }).artwork_url).toBe("b");
    expect(norm({ name: "x", image: null, artwork: "c" }).artwork_url).toBe("c");
    expect(norm({ name: "x", image: "" }).artwork_url).toBeNull();
  });

  it("reads previews from preview_url or Krate's previewUrl", () => {
    expect(norm({ name: "x", preview_url: "p" }).preview_url).toBe("p");
    expect(norm({ title: "x", previewUrl: "q" }).preview_url).toBe("q");
  });

  it("reads isrc, artist_id and explicit", () => {
    const track = norm({ name: "x", isrc: " GB1 ", artist_id: "a1", explicit: true });
    expect([track.isrc, track.artist_id, track.explicit]).toEqual(["GB1", "a1", true]);
    expect(norm({ name: "x", explicit: "yes" }).explicit).toBeNull();
  });
});

describe("normalizeTrack: numbers", () => {
  it("reads BPM from numbers and numeric strings, bpm before tempo", () => {
    expect(norm({ name: "x", bpm: 124.5 }).bpm).toBe(124.5);
    expect(norm({ name: "x", bpm: " 128 " }).bpm).toBe(128);
    expect(norm({ name: "x", tempo: 122 }).bpm).toBe(122);
    expect(norm({ name: "x", bpm: 126, tempo: 122 }).bpm).toBe(126);
  });

  it.each([0, -120, NaN, Infinity, "", "fast", null, true])("BPM %j is unknown", (bpm) => {
    expect(norm({ name: "x", bpm }).bpm).toBeNull();
  });

  it("stores energy and danceability as 0–1 from 0–1, Krate's 1–10 or percent", () => {
    expect(norm({ name: "x", energy: 0.72 }).energy).toBe(0.72);
    expect(norm({ name: "x", energy: 7 }).energy).toBe(0.7);
    expect(norm({ name: "x", energy: 10 }).energy).toBe(1);
    expect(norm({ name: "x", energy: 72 }).energy).toBe(0.72);
    expect(norm({ name: "x", energy: "0.5" }).energy).toBe(0.5);
    expect(norm({ name: "x", danceability: 0 }).danceability).toBe(0);
    expect(norm({ name: "x", danceability: 64 }).danceability).toBe(0.64);
  });

  it.each([-1, 150, "high", null])("energy %j is unknown", (energy) => {
    expect(norm({ name: "x", energy }).energy).toBeNull();
  });

  it("reads duration and popularity, keeping 0", () => {
    const track = norm({ name: "x", duration_ms: 0, popularity: "41" });
    expect([track.duration_ms, track.popularity]).toEqual([0, 41]);
    expect(norm({ name: "x", duration_ms: -5 }).duration_ms).toBeNull();
  });

  it("reads release_date, else Krate's year", () => {
    expect(norm({ name: "x", release_date: "2019-03-01", year: 2018 }).release_date).toBe("2019-03-01");
    expect(norm({ title: "x", year: 2004 }).release_date).toBe("2004");
    expect(norm({ title: "x", year: 0 }).release_date).toBeNull();
  });
});

describe("normalizeTrack: key", () => {
  it("reads the musical key from musical_key, then key (strings only)", () => {
    expect(norm({ name: "x", musical_key: "Am", key: "C" }).musical_key).toBe("Am");
    expect(norm({ name: "x", key: " F#m " }).musical_key).toBe("F#m");
    expect(norm({ name: "x", key: 9 }).musical_key).toBeNull();
  });

  it("reads Camelot from a label, a CamelotKey or camelot_label", () => {
    expect(norm({ name: "x", camelot: " 8A " }).camelot).toBe("8A");
    expect(norm({ name: "x", camelot: { number: 8, letter: "A", label: "8A", musicalKey: "Am" } }).camelot).toBe("8A");
    expect(norm({ name: "x", camelot: null, camelot_label: "4B" }).camelot).toBe("4B");
    expect(norm({ name: "x", camelot: "" }).camelot).toBeNull();
  });

  it("never derives one from the other", () => {
    const track = norm({ name: "x", musical_key: "Am" });
    expect(track.camelot).toBeNull();
    expect(norm({ name: "x", camelot: "8A" }).musical_key).toBeNull();
  });
});

describe("normalizeTrack: genres, sources, confidence, provider", () => {
  it("reads genres from a list, a comma list or Krate's genre, trimmed and deduped", () => {
    expect(norm({ name: "x", genres: ["afro house", " afro house", "", "deep house"] }).genres).toEqual([
      "afro house",
      "deep house",
    ]);
    expect(norm({ title: "x", genre: "UK Garage, 2-step" }).genres).toEqual(["UK Garage", "2-step"]);
    expect(norm({ name: "x", genres: null }).genres).toEqual([]);
  });

  it("reads Krate web sources and provider readings, dropping unlabeled ones", () => {
    const track = norm({
      title: "x",
      sources: [
        { label: "Beatport", url: "https://www.beatport.com/track/x/1" },
        { kind: "provider", label: "reccobeats", bpm: "124", camelot: "8A" },
        { kind: "provider", label: "soundnet", bpm: null },
        { url: "https://example.com" },
        "Beatport",
      ],
    });
    expect(track.sources).toEqual([
      { kind: "web", label: "Beatport", url: "https://www.beatport.com/track/x/1" },
      { kind: "provider", label: "reccobeats", bpm: 124, camelot: "8A" },
      { kind: "provider", label: "soundnet", bpm: null },
    ]);
    expect(norm({ title: "x", sources: "Beatport" }).sources).toEqual([]);
  });

  it("reads confidence levels and What's Next's low_confidence flag", () => {
    expect(norm({ title: "x", confidence: "High" }).confidence).toBe("high");
    expect(norm({ title: "x", confidence: "certain" }).confidence).toBeNull();
    expect(norm({ name: "x", low_confidence: true }).confidence).toBe("low");
    expect(norm({ name: "x", low_confidence: false }).confidence).toBeNull();
    expect(norm({ title: "x", confidence: "medium", low_confidence: true }).confidence).toBe("medium");
  });

  it("reads the provider from provider, then tracks_cache's source", () => {
    expect(norm({ title: "x", source: "reccobeats" }).provider).toBe("reccobeats");
    expect(norm({ title: "x", provider: "deezer", source: "essentia" }).provider).toBe("deezer");
  });
});

describe("normalizeTrack: whole shapes", () => {
  it("a tracks_cache row", () => {
    expect(
      norm({
        spotify_id: "s1",
        artist: "Mara Vance",
        title: "Umoya",
        bpm: 122,
        musical_key: "Am",
        camelot_label: "8A",
        source: "reccobeats",
        popularity: 33,
        genres: ["afro house"],
        artwork_url: "/api/mock/artwork/a1.svg?size=300",
        release_date: "2023-02-10",
        cached_at: "2026-12-09T05:30:00.000Z",
        lookup_attempted_at: null,
        essentia_attempted_at: null,
      })
    ).toEqual({
      ...emptyTrack(),
      spotify_id: "s1",
      title: "Umoya",
      artist: "Mara Vance",
      bpm: 122,
      musical_key: "Am",
      camelot: "8A",
      genres: ["afro house"],
      artwork_url: "/api/mock/artwork/a1.svg?size=300",
      popularity: 33,
      release_date: "2023-02-10",
      provider: "reccobeats",
    });
  });

  it("a What's Next pick", () => {
    expect(
      norm({
        spotify_id: "s2",
        name: "Kwaito Memory",
        artist: "Thando M",
        image: null,
        bpm: 121,
        camelot: "9A",
        compatibility: { type: "adjacent", score: 90, label: "Adjacent" },
        reason: "Often played after Umoya",
        low_confidence: true,
      })
    ).toEqual({
      ...emptyTrack(),
      spotify_id: "s2",
      title: "Kwaito Memory",
      artist: "Thando M",
      bpm: 121,
      camelot: "9A",
      confidence: "low",
    });
  });

  it("a Krate pool row", () => {
    expect(
      norm({
        id: 42,
        gigId: 3,
        position: 7,
        bucket: "pool",
        artist: "Disclosure",
        title: "Latch",
        mix: "Extended Mix",
        bpm: 122,
        camelot: "4A",
        energy: 8,
        year: 2012,
        genre: "UK Garage",
        reason: "Rooftop crowd-pleaser",
        confidence: "high",
        sources: [{ label: "Beatport", url: "https://www.beatport.com/track/latch/1" }],
        beatportUrl: "https://www.beatport.com/track/latch/1",
        previewUrl: "https://cdns-preview.dzcdn.net/x.mp3",
        previewProvider: "deezer",
        surprise: false,
        reaction: "fire",
      })
    ).toEqual({
      ...emptyTrack(),
      title: "Latch",
      artist: "Disclosure",
      mix: "Extended Mix",
      bpm: 122,
      camelot: "4A",
      energy: 0.8,
      genres: ["UK Garage"],
      preview_url: "https://cdns-preview.dzcdn.net/x.mp3",
      release_date: "2012",
      sources: [{ kind: "web", label: "Beatport", url: "https://www.beatport.com/track/latch/1" }],
      confidence: "high",
    });
  });

  it("emptyTrack returns a fresh object each time", () => {
    const a = emptyTrack();
    a.genres.push("x");
    expect(emptyTrack().genres).toEqual([]);
  });
});

describe("trackKey", () => {
  it("is the track id when there is one", () => {
    expect(trackKey(norm({ spotify_id: "s1", title: "x" }))).toBe("s1");
  });

  it("else artist, title and mix, case- and space-insensitive", () => {
    const a = norm({ title: "Latch", artist: "Disclosure", mix: "Extended Mix" });
    const b = norm({ title: " latch ", artist: "DISCLOSURE", mix: "extended  mix" });
    expect(trackKey(a)).toBe("~disclosure|latch|extended mix");
    expect(trackKey(b)).toBe(trackKey(a));
    expect(trackKey(norm({ title: "Latch", artist: "Disclosure" }))).not.toBe(trackKey(a));
  });
});

describe("toTrackResult", () => {
  it("round-trips search results (the iTunes null spotify_id marker isn't kept)", () => {
    expect(toTrackResult(norm({ ...SPOTIFY_RESULT }))).toEqual(SPOTIFY_RESULT);
    const { spotify_id: _marker, ...itunes } = ITUNES_RESULT;
    expect(toTrackResult(norm({ ...ITUNES_RESULT }))).toEqual(itunes);
  });

  it("fills the fields a search result needs", () => {
    expect(toTrackResult(emptyTrack())).toEqual({
      id: "",
      name: "",
      artist: "",
      artist_id: null,
      album: "",
      image: null,
      preview_url: null,
      duration_ms: 0,
      popularity: 0,
      explicit: false,
      release_date: null,
      isrc: null,
    });
  });
});

// Verbatim copies of the code that the shared model replaced, as oracles.

/** components/track-search.tsx `loadFavorites` before Phase 1. */
function favoriteToResultBefore(f: FavoriteTrack): TrackResult {
  return {
    id: f.spotify_id,
    name: f.name,
    artist: f.artist,
    artist_id: null,
    album: "",
    image: f.image ?? null,
    preview_url: null,
    duration_ms: 0,
    popularity: 0,
    explicit: false,
    release_date: null,
    isrc: null,
  };
}

/** lib/compatibility-pair.ts `metadataToTrackResult` before Phase 1. */
function metadataToTrackResultBefore(
  id: string,
  meta: { name?: string; artist?: string; album?: string; image?: string | null; duration_ms?: number }
): TrackResult {
  return {
    id,
    name: meta.name?.trim() || "Unknown Track",
    artist: meta.artist?.trim() || "Unknown Artist",
    album: meta.album?.trim() || "",
    artist_id: null,
    image: meta.image?.trim() || null,
    preview_url: null,
    duration_ms: meta.duration_ms ?? 0,
    popularity: 0,
    explicit: false,
    release_date: null,
  };
}

describe("unchanged behaviour of moved callers", () => {
  const favorites: FavoriteTrack[] = [
    {
      name: "Umoya",
      artist: "Mara Vance",
      spotify_id: "s1",
      bpm: 122,
      key: "Am",
      camelot: "8A",
      image: "/api/mock/artwork/a1.svg?size=300",
      saved_at: "2026-12-09T02:30:00.000Z",
    },
    { name: "No Art", artist: "", spotify_id: "1440833098", bpm: null, key: null, camelot: null, image: null, saved_at: "x" },
  ];

  it.each(favorites)("the search box's favorites list: $name", (favorite) => {
    expect(toTrackResult(normalizeTrack(favorite) ?? emptyTrack())).toStrictEqual(favoriteToResultBefore(favorite));
  });

  const metadata: [string, Parameters<typeof metadataToTrackResult>[1]][] = [
    [
      "s1",
      {
        name: "Umoya",
        artist: "Mara Vance",
        album: "Umoya EP",
        image: "https://i.scdn.co/image/x",
        duration_ms: 381000,
      },
    ],
    ["s2", { name: "  ", artist: "", album: " ", image: "  ", duration_ms: undefined }],
    ["s3", {}],
    ["", {}],
    // `/api/tracks/metadata` sends more fields; only the declared ones are read.
    ["s4", { name: "Hold", release_date: "2024-01-01", spotify_id: "other" } as Parameters<typeof metadataToTrackResult>[1]],
  ];

  it.each(metadata)("metadataToTrackResult(%j, …)", (id, meta) => {
    // `isrc: null` is new; consumers read `isrc ?? null`, so absent and null are the same.
    expect(metadataToTrackResult(id, meta)).toStrictEqual({ ...metadataToTrackResultBefore(id, meta), isrc: null });
  });
});
