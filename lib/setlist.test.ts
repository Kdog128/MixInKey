import { afterEach, describe, expect, it, vi } from "vitest";
import type { CamelotKey } from "@/lib/camelot";
import { parseMusicalKeyString } from "@/lib/camelot";
import {
  addTrackToSetlist,
  applyBpmChange,
  buildSetlistTrack,
  getSetlistTracks,
  normalizeSetlistTrack,
  pacingUndoRows,
  setlistSavePayload,
  type SetlistTrack,
} from "@/lib/setlist";
import type { TrackAnalysis, TrackResult } from "@/lib/track";

// Verbatim copies of the code that the shared track model replaced, as oracles.

/** lib/setlist.ts before Phase 1. */
function normalizeSetlistTrackBefore(track: SetlistTrack): SetlistTrack {
  const bpm = track.bpm ?? null;
  const image = track.image?.trim() || null;
  return {
    ...track,
    image,
    original_bpm: track.original_bpm ?? bpm,
  };
}

/** lib/setlist.ts before Phase 1. */
function buildSetlistTrackBefore(
  track: TrackResult,
  features?: Pick<TrackAnalysis, "bpm" | "musical_key" | "camelot"> | null,
  position = 0
): SetlistTrack {
  return {
    spotify_id: track.id,
    position,
    name: track.name,
    artist: track.artist,
    album: track.album,
    image: track.image,
    bpm: features?.bpm ?? null,
    original_bpm: features?.bpm ?? null,
    musical_key: features?.musical_key ?? null,
    camelot_label: features?.camelot?.label ?? null,
    duration_ms: track.duration_ms,
  };
}

interface Recommended {
  spotify_id: string;
  name: string;
  artist: string;
  image: string | null;
  bpm: number | null;
  camelot: string;
}

/** app/setlist/page.tsx `handleAddRecommended` and app/recommendations/page.tsx `addRecommendedToSet` before Phase 1. */
function recommendedToSetlistBefore(track: Recommended): SetlistTrack {
  const camelot = parseMusicalKeyString(track.camelot);
  return buildSetlistTrackBefore(
    {
      id: track.spotify_id,
      name: track.name,
      artist: track.artist,
      artist_id: null,
      album: "",
      image: track.image,
      preview_url: null,
      duration_ms: 0,
      popularity: 0,
      explicit: false,
      release_date: null,
    },
    {
      bpm: track.bpm,
      musical_key: camelot?.musicalKey ?? null,
      camelot,
    }
  );
}

const ROW: SetlistTrack = {
  spotify_id: "4uLU6hMCjMI75M1A2tKUQC",
  position: 1,
  name: "Night Garden",
  artist: "Mara Vance",
  album: "Night Garden EP",
  image: "/api/mock/artwork/a1.svg?size=300",
  bpm: 120,
  original_bpm: 120,
  musical_key: "Am",
  camelot_label: "8A",
  duration_ms: 384000,
};

/** A stored row from before `original_bpm` existed. */
function legacy(row: SetlistTrack): SetlistTrack {
  const { original_bpm: _dropped, ...rest } = row;
  return rest as SetlistTrack;
}

const STORED: [string, SetlistTrack][] = [
  ["a current row", ROW],
  ["a row with a hand-edited BPM", { ...ROW, bpm: 123, original_bpm: 120 }],
  ["a legacy row without original_bpm", legacy(ROW)],
  ["a legacy row without original_bpm or BPM", legacy({ ...ROW, bpm: null, musical_key: null, camelot_label: null })],
  ["a blank image", { ...ROW, image: "   " }],
  ["an empty image", { ...ROW, image: "" }],
  ["a padded image", { ...ROW, image: " https://i.scdn.co/image/x " }],
  ["an iTunes-fallback id", { ...ROW, spotify_id: "1440833098" }],
  ["an unknown track from /api/setlists/[id]", {
    spotify_id: "gone",
    position: 3,
    name: "Unknown Track",
    artist: "Unknown Artist",
    album: "",
    image: null,
    bpm: null,
    original_bpm: null,
    musical_key: null,
    camelot_label: null,
    duration_ms: 0,
  }],
  ["original_bpm 0 is kept", { ...ROW, original_bpm: 0 }],
];

describe("normalizeSetlistTrack", () => {
  it.each(STORED)("matches the old normalizer for %s", (_name, row) => {
    expect(normalizeSetlistTrack(row)).toStrictEqual(normalizeSetlistTrackBefore(row));
  });

  it("drops fields that aren't part of a set row", () => {
    const row = { ...ROW, energy: 7, reason: "x" } as SetlistTrack;
    expect(normalizeSetlistTrack(row)).toStrictEqual(ROW);
  });

  it("reads numeric-string BPMs as numbers (the old code kept the string)", () => {
    const row = { ...ROW, bpm: "124", original_bpm: undefined } as unknown as SetlistTrack;
    expect(normalizeSetlistTrack(row)).toMatchObject({ bpm: 124, original_bpm: 124 });
  });
});

describe("stored sets still load", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads a legacy localStorage set through the normalizer", () => {
    const stored = STORED.map(([, row]) => row);
    const storage = new Map([["dj-companion-setlist", JSON.stringify(stored)]]);
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });

    const parsed = JSON.parse(storage.get("dj-companion-setlist")!) as SetlistTrack[];
    expect(getSetlistTracks()).toStrictEqual(parsed.map(normalizeSetlistTrackBefore));

    const { tracks, added } = addTrackToSetlist({ ...ROW, spotify_id: "new" });
    expect(added).toBe(true);
    expect(tracks.map((t) => t.position)).toEqual(stored.map((_, i) => i + 1).concat(stored.length + 1));
  });
});

const AM: CamelotKey = { number: 8, letter: "A", label: "8A", musicalKey: "Am" };

const SPOTIFY_RESULT: TrackResult = {
  id: "4uLU6hMCjMI75M1A2tKUQC",
  name: "Night Garden",
  artist: "Mara Vance",
  artist_id: "1xU8B4r1VkJ6rG0b6gqLqv",
  album: "Night Garden EP",
  image: "https://i.scdn.co/image/x",
  preview_url: null,
  duration_ms: 384000,
  popularity: 41,
  explicit: false,
  release_date: "2024-05-17",
  isrc: "GBKPL2400123",
};

const ITUNES_RESULT: TrackResult = {
  ...SPOTIFY_RESULT,
  id: "1440833098",
  spotify_id: null,
  artist_id: null,
  image: null,
  isrc: null,
};

const FEATURES = {
  popularity: 41,
  duration_ms: 384000,
  explicit: false,
  genres: ["afro house"],
  release_date: "2024-05-17",
  bpm: 120,
  musical_key: "A minor",
  camelot: AM,
  source: "reccobeats",
};

describe("buildSetlistTrack from a search result and its analysis", () => {
  const cases: [string, TrackResult, TrackAnalysis | null | undefined, number?][] = [
    ["Spotify result + full Compatibility features", SPOTIFY_RESULT, FEATURES],
    ["iTunes fallback result", ITUNES_RESULT, FEATURES],
    ["features without BPM/key", SPOTIFY_RESULT, { bpm: null, musical_key: null, camelot: null }],
    ["a key but no Camelot", SPOTIFY_RESULT, { bpm: 120, musical_key: "Am", camelot: null }],
    ["null features", SPOTIFY_RESULT, null],
    ["no features", SPOTIFY_RESULT, undefined],
    ["a position", SPOTIFY_RESULT, FEATURES, 4],
    ["a search result with no duration", { ...SPOTIFY_RESULT, duration_ms: 0 }, FEATURES],
  ];

  it.each(cases)("matches the old builder: %s", (_name, track, features, position) => {
    expect(buildSetlistTrack(track, features, position)).toStrictEqual(
      buildSetlistTrackBefore(track, features, position)
    );
  });

  it("uses the analysis as given even when the track carries its own BPM/key", () => {
    const own = { ...SPOTIFY_RESULT, bpm: 99, camelot: "1A" };
    expect(buildSetlistTrack(own, FEATURES)).toMatchObject({ bpm: 120, musical_key: "A minor", camelot_label: "8A" });
  });
});

describe("buildSetlistTrack from a recommendation", () => {
  const pick: Recommended = {
    spotify_id: "s2",
    name: "Kwaito Memory",
    artist: "Thando M",
    image: "/api/mock/artwork/a2.svg?size=300",
    bpm: 121,
    camelot: "9A",
  };
  const cases: [string, Recommended][] = [
    ["a Camelot label", pick],
    ["a lowercase label", { ...pick, camelot: "9a" }],
    ["a padded label", { ...pick, camelot: " 12B " }],
    ["a key name instead of a label", { ...pick, camelot: "F#m" }],
    ["no key", { ...pick, camelot: "" }],
    ["an unreadable key", { ...pick, camelot: "13C" }],
    ["no BPM or artwork", { ...pick, bpm: null, image: null }],
  ];

  it.each(cases)("matches the old What's Next / Recommendations builders: %s", (_name, rec) => {
    const withCompatibility = { ...rec, compatibility: { type: "adjacent", score: 90, label: "Adjacent" } };
    expect(buildSetlistTrack(withCompatibility)).toStrictEqual(recommendedToSetlistBefore(rec));
  });

  it("keeps a track's own musical key and canonicalises its label", () => {
    expect(buildSetlistTrack({ title: "Latch", artist: "Disclosure", musical_key: "A minor", camelot: "8a" })).toMatchObject({
      spotify_id: "",
      name: "Latch",
      musical_key: "A minor",
      camelot_label: "8A",
    });
  });
});

describe("the working set's gig link", async () => {
  const { parseSetlistGig } = await import("@/lib/setlist");
  const id = "5b0e8f0a-1c2d-4e3f-8a9b-0c1d2e3f4a5b";

  it("reads a stored id + name and rejects anything else", () => {
    expect(parseSetlistGig(JSON.stringify({ id, name: "Blue Light Friday" }))).toEqual({ id, name: "Blue Light Friday" });
    expect(parseSetlistGig(JSON.stringify({ id }))).toEqual({ id, name: "" });
    expect(parseSetlistGig(JSON.stringify({ id: "not-a-uuid", name: "x" }))).toBeNull();
    expect(parseSetlistGig("{")).toBeNull();
    expect(parseSetlistGig(null)).toBeNull();
  });
});

describe("saving and editing the working set", () => {
  const row = (spotify_id: string, position: number, extra: Partial<SetlistTrack> = {}): SetlistTrack => ({
    spotify_id,
    position,
    name: spotify_id.toUpperCase(),
    artist: "Artist",
    album: "",
    image: null,
    bpm: 124,
    original_bpm: 124,
    musical_key: "A minor",
    camelot_label: "8A",
    duration_ms: 300_000,
    ...extra,
  });
  const ids = (rows: SetlistTrack[]) => rows.map((r) => r.spotify_id);

  it("saves positions in the order the planner shows, not the rows' own positions", () => {
    // A fit inserted as #2 arrives with position 0; a peak-hour reorder keeps each row's old position.
    expect(setlistSavePayload([row("a", 1), row("x", 0), row("b", 2)])).toEqual([
      { spotify_id: "a", position: 1 },
      { spotify_id: "x", position: 2 },
      { spotify_id: "b", position: 3 },
    ]);
    expect(setlistSavePayload([row("c", 3), row("a", 1), row("b", 2)]).map((t) => t.position)).toEqual([1, 2, 3]);
  });

  it("applies an Energy Arc BPM drag to the current rows, keeping what changed since the chart drew", () => {
    const shown = [row("a", 1), row("b", 2, { bpm: null, musical_key: null, camelot_label: null })];
    // Since the drag began: b's analysis came back and c was added.
    const current = [row("a", 1), row("b", 2, { bpm: 126 }), row("c", 3)];
    const next = applyBpmChange(current, shown, 0, 127.6);
    expect(ids(next)).toEqual(["a", "b", "c"]);
    expect(next[0]).toMatchObject({ bpm: 128, original_bpm: 124 });
    expect(next[1]).toMatchObject({ bpm: 126, musical_key: "A minor" });
    // The dragged track moved in the meantime: the change follows it, not the index.
    expect(applyBpmChange([row("c", 1), row("a", 2)], shown, 0, 130).map((t) => t.bpm)).toEqual([124, 130]);
    // It was removed: nothing changes.
    expect(applyBpmChange([row("b", 1)], shown, 0, 130)).toEqual([row("b", 1)]);
  });

  it("changes only the dragged occurrence of a track that's in the set twice", () => {
    const shown = [row("a", 1), row("b", 2), row("a", 3)];
    const current = [row("a", 1), row("b", 2), row("a", 3), row("c", 4)];
    expect(applyBpmChange(current, shown, 2, 130).map((t) => t.bpm)).toEqual([124, 124, 130, 124]);
    expect(applyBpmChange(current, shown, 0, 118).map((t) => t.bpm)).toEqual([118, 124, 124, 124]);
  });

  it("offers the pacing undo only while the set is still the one the fix produced", () => {
    const before = [row("a", 1), row("b", 2), row("c", 3)];
    const after = [row("c", 1), row("a", 2), row("b", 3)];
    const undo = { before, after };
    expect(pacingUndoRows(undo, after)).toEqual(before);
    // A BPM tweak since the fix keeps the order, so the undo still applies.
    expect(pacingUndoRows(undo, [row("c", 1, { bpm: 128 }), row("a", 2), row("b", 3)])).toEqual(before);
    // Another set loaded, a new set, an import or any reorder: set B must not get set A's tracks.
    expect(pacingUndoRows(undo, [row("x", 1), row("y", 2)])).toBeNull();
    expect(pacingUndoRows(undo, [])).toBeNull();
    expect(pacingUndoRows(undo, [row("a", 1), row("c", 2), row("b", 3)])).toBeNull();
    expect(pacingUndoRows(null, after)).toBeNull();
  });
});
