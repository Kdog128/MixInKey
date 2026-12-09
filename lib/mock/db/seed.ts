/**
 * Seed data for the mock-mode in-memory DB, chosen by `MOCK_SEED`
 * (`lib/mock/env.ts`):
 *
 * - `demo` (default): `tracks_cache` from the fixture catalog, plus a lazy
 *   per-visitor seed — `DEMO_SEED`'s favorites, setlists and comparison
 *   history — given to each client_id the first time it touches a
 *   per-visitor table (`ensureClientSeeded` in `store.ts`). Any fresh browser
 *   therefore lands on populated Favorites, Set Planner and History pages.
 * - `cache`: `tracks_cache` only; per-visitor pages start empty.
 * - `none` (`MOCK_SEED=0`): every table starts empty.
 *
 * Content is deterministic (timestamps are relative to `mockNow()`, so
 * `MOCK_NOW` pins them); only row ids are random. Seed tracks must be known
 * to every provider (empty `missing`) so their BPM/key are cached.
 *
 * Used by `store.ts`. Key exports: `seedGlobalTables`, `seedClientTables`,
 * `DEMO_SEED`.
 */
import { mockArtworkUrl } from "@/lib/mock/artwork";
import {
  artistLine,
  MOCK_TRACKS,
  providerView,
  type MockProviderName,
  type MockTrack,
  type ProviderReading,
} from "@/lib/mock/catalog";
import { MOCK_TABLES, materializeRow, type MockTables, type Row } from "@/lib/mock/db/schema";
import { mockNow, mockSeed } from "@/lib/mock/env";
import { computeOverallCompatibility } from "@/lib/compatibility-score";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Per-visitor demo content, by catalog title. */
export const DEMO_SEED = {
  favorites: [
    "Umoya",
    "Hold the Light - Extended Mix",
    "Two Step Romance (feat. Kayla Strand)",
    "Rue de la Nuit",
    "Paper Lanterns",
    "Calle Caliente",
  ],
  setlists: [
    {
      name: "Friday Warm-up — Deep & Afro",
      daysAgo: 2,
      tracks: [
        "Night Garden",
        "Sunset over Durban",
        "Ashanti Gold",
        "River Song - Afro Mix",
        "Umoya",
        "Okada Ride",
      ],
    },
    {
      // 8 tracks: exercises the Energy Arc's 6+-track clipping bug.
      name: "UKG Peak Hour",
      daysAgo: 5,
      tracks: [
        "Tension Wire",
        "Pirate Radio Sunday",
        "Rooftop in Peckham",
        "Overtime",
        "Wobble Theory",
        "Lights on Lower Marsh",
        "Sheffield Shuffle",
        "Speed Trap",
      ],
    },
  ],
  comparisons: [
    { tracks: ["Umoya", "Kwaito Memory"], hoursAgo: 2 },
    { tracks: ["Hold the Light - Extended Mix", "Rue de la Nuit"], hoursAgo: 26 },
    { tracks: ["Calle Caliente", "Backroom Ritual"], hoursAgo: 50 },
    { tracks: ["Two Step Romance (feat. Kayla Strand)", "Say It Twice"], hoursAgo: 4 * 24 + 3 },
    { tracks: ["Paper Lanterns", "Neon Hearts"], hoursAgo: 6 * 24 + 5 },
  ],
} as const;

const CACHE_PROVIDERS: MockProviderName[] = ["reccobeats", "getsongbpm", "soundnet"];

function seedTrack(title: string): MockTrack {
  const track = MOCK_TRACKS.find((t) => t.title === title);
  if (!track || track.missing.size > 0) {
    throw new Error(`[mock-db] Seed track "${title}" must be in the catalog and known to every provider`);
  }
  return track;
}

/** What a provider pass would cache: the first fast provider that knows the track. */
function cachedReading(track: MockTrack): { reading: ProviderReading; source: MockProviderName } {
  for (const source of CACHE_PROVIDERS) {
    const reading = providerView(track, source);
    if (reading) return { reading, source };
  }
  throw new Error(`[mock-db] No provider knows "${track.title}"`);
}

const iso = (ms: number) => new Date(ms).toISOString();
const artwork = (track: MockTrack) => mockArtworkUrl(track.album.id, "300");

function referencedTitles(): string[] {
  return [
    ...DEMO_SEED.favorites,
    ...DEMO_SEED.setlists.flatMap((s) => s.tracks),
    ...DEMO_SEED.comparisons.flatMap((c) => c.tracks),
  ];
}

/** Global tables: `tracks_cache` rows for the catalog's cached tracks and every per-visitor seed track. */
export function seedGlobalTables(tables: MockTables): void {
  if (mockSeed() === "none") return;
  const now = mockNow();
  const tracks = new Set([...MOCK_TRACKS.filter((t) => t.seedCached), ...referencedTitles().map(seedTrack)]);

  tables.tracks_cache = [...tracks].map((track, i) => {
    const { reading, source } = cachedReading(track);
    return materializeRow(MOCK_TABLES.tracks_cache, {
      spotify_id: track.id,
      artist: artistLine(track),
      title: track.title,
      bpm: reading.bpm,
      musical_key: reading.camelot.musicalKey,
      camelot_label: reading.camelot.label,
      source,
      popularity: track.popularity,
      genres: track.genres,
      artwork_url: artwork(track),
      release_date: track.album.releaseDate,
      cached_at: iso(now - i * 3 * HOUR),
    });
  });
}

function compatibilityScore(a: MockTrack, b: MockTrack): number {
  const features = (track: MockTrack) => {
    const { bpm, camelot } = cachedReading(track).reading;
    const { popularity, durationMs: duration_ms, genres } = track;
    return { bpm, camelot, popularity, duration_ms, genres, release_date: track.album.releaseDate };
  };
  return computeOverallCompatibility(features(a), features(b))?.score ?? 0;
}

/** Per-visitor demo rows for one client_id (`demo` seed only). */
export function seedClientTables(tables: MockTables, clientId: string): void {
  if (mockSeed() !== "demo") return;
  const now = mockNow();
  const rows = (table: keyof typeof MOCK_TABLES, values: Row) =>
    tables[table].push(materializeRow(MOCK_TABLES[table], values));

  DEMO_SEED.favorites.map(seedTrack).forEach((track, i) => {
    const { reading } = cachedReading(track);
    rows("favorites", {
      client_id: clientId,
      spotify_id: track.id,
      name: track.title,
      artist: artistLine(track),
      bpm: reading.bpm,
      musical_key: reading.camelot.musicalKey,
      camelot: reading.camelot.label,
      image: artwork(track),
      saved_at: iso(now - (3 + i * 19) * HOUR),
    });
  });

  for (const setlist of DEMO_SEED.setlists) {
    const id = crypto.randomUUID();
    rows("setlists", {
      id,
      name: setlist.name,
      created_at: iso(now - setlist.daysAgo * DAY),
      client_id: clientId,
    });
    // 1-based, like the Set Planner writes them (lib/setlist.ts withPositions).
    setlist.tracks.forEach((title, index) =>
      rows("setlist_tracks", { setlist_id: id, spotify_id: seedTrack(title).id, position: index + 1 })
    );
  }

  for (const { tracks, hoursAgo } of DEMO_SEED.comparisons) {
    const [a, b] = tracks.map(seedTrack);
    rows("comparison_history", {
      track1_spotify_id: a.id,
      track2_spotify_id: b.id,
      score: compatibilityScore(a, b),
      compared_at: iso(now - hoursAgo * HOUR),
      client_id: clientId,
    });
  }
}
