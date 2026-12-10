/**
 * The recs lab's golden set: seed tracks, the owner's 👍/👎 on the engine's
 * picks for each, and the score that every engine change is measured by.
 *
 * `GOLDEN_SEEDS` is the owner's test pair plus 20 house, UK garage and Afro
 * house tracks (resolved on Spotify by title and artist): the rows the
 * `recs_golden_seeds` migration seeds, used until it's applied (the test
 * fails if the two drift apart). `MOCK_GOLDEN_SEEDS`
 * and `MOCK_GOLDEN_RATINGS` are the fixture equivalent used in mock mode and
 * by `golden.test.ts`, which fails if an engine change drops the score below
 * `MOCK_GOLDEN_BASELINE`.
 *
 * Score: for each rated seed, the share of the engine's top `GOLDEN_K` picks
 * the owner liked minus the share they disliked, averaged over seeds (−1…1).
 * Unrated picks count for neither and are reported, so a score built on few
 * ratings says so.
 */
import { trackKey } from "@/lib/recs/normalize";

export type GoldenGenre = "house" | "tech house" | "uk garage" | "afro house";

export interface GoldenSeed {
  id: string;
  title: string;
  artist: string;
  genre: GoldenGenre;
  /** Known Spotify id (mock catalog); live seeds are found by search. */
  spotify_id?: string;
  /** The track played before it, as in the owner's test pair. */
  paired_with?: { title: string; artist: string; spotify_id?: string; album?: string };
}

export interface GoldenRating {
  seed_id: string;
  /** `trackKey(name, artist)`, so a rating survives a different Spotify release of the same song. */
  pick_key: string;
  pick_spotify_id: string | null;
  pick_name: string;
  pick_artist: string;
  rating: 1 | -1;
}

/** How many picks per seed are scored: what What's Next shows. */
export const GOLDEN_K = 3;

const seed = (id: string, title: string, artist: string, genre: GoldenGenre, extra: Partial<GoldenSeed> = {}): GoldenSeed => ({
  id,
  title,
  artist,
  genre,
  ...extra,
});

/** The owner's test pair, then 20 house, UK garage and Afro house tracks. Mirrors the `recs_golden_seeds` rows. */
export const GOLDEN_SEEDS: GoldenSeed[] = [
  seed("dont-believe-it", "DON'T BELIEVE IT", "John Summit, Absolutely", "tech house", {
    spotify_id: "5TbTOkgK8UAjtjIuIVPAjE",
    paired_with: {
      title: "Witch Doctor (Hot Since 82 Remix) / U Won't C Me (Accapella) - Mixed",
      artist: "John Summit, Nic Fanciulli, Mystic Bill, Hot Since 82",
      album: "Defected In The House Ibiza 2026 (DJ Mix)",
    },
  }),
  seed("losing-it", "Losing It", "FISHER", "tech house"),
  seed("where-you-are", "Where You Are", "John Summit, Hayla", "tech house"),
  seed("cola", "Cola", "CamelPhat, Elderbrook", "house"),
  seed("turn-off-the-lights", "Turn Off The Lights", "Chris Lake, Alexis Roberts", "tech house"),
  seed("lose-control", "Lose Control", "MEDUZA, Becky Hill, Goodboys", "house"),
  seed("piece-of-your-heart", "Piece Of Your Heart", "MEDUZA, Goodboys", "house"),
  seed("show-me-love", "Show Me Love", "Robin S", "house"),
  seed("finally", "Finally", "Kings Of Tomorrow", "house"),
  seed("seventeen", "17", "MK", "house"),
  seed("hey-hey", "Hey Hey", "Dennis Ferrer", "house"),
  seed("re-rewind", "Re-Rewind (The Crowd Say Bo Selecta)", "Artful Dodger, Craig David", "uk garage"),
  seed("flowers", "Flowers", "Sweet Female Attitude", "uk garage"),
  seed("gabriel", "Gabriel", "Roy Davis Jr., Peven Everett", "uk garage"),
  seed("sincere", "Sincere", "MJ Cole", "uk garage"),
  seed("sweet-like-chocolate", "Sweet Like Chocolate", "Shanks & Bigfoot", "uk garage"),
  seed("little-bit-of-lovin", "Little Bit Of Lovin'", "Kele Le Roc", "uk garage"),
  seed("jerusalema", "Jerusalema", "Master KG, Nomcebo Zikode", "afro house"),
  seed("mwaki", "Mwaki", "Zerb, Sofiya Nzau", "afro house"),
  seed("drive", "Drive", "Black Coffee, David Guetta, Delilah Montagu", "afro house"),
  seed("move", "Move", "Adam Port, Stryv, Keinemusik, Malachiii", "afro house"),
];

/** Fixture seeds for mock mode and tests: the pair and catalog tracks with known neighbours. */
export const MOCK_GOLDEN_SEEDS: GoldenSeed[] = [
  seed("dont-believe-it", "DON’T BELIEVE IT", "John Summit, Absolutely", "tech house", {
    spotify_id: "mock-dont-believe-it",
    paired_with: {
      title: "Witch Doctor (Hot Since 82 Remix) / U Won’t C Me (Accapella) - Mixed",
      artist: "John Summit, Nic Fanciulli, Mystic Bill, Hot Since 82",
      spotify_id: "mock-witch-doctor-mixed",
      album: "Defected In The House Ibiza 2026 (DJ Mix)",
    },
  }),
  seed("concrete-bloom", "Concrete Bloom", "Mara Vey", "tech house", { spotify_id: "mock-concrete-bloom" }),
  seed("late-checkout", "Late Checkout", "Kilo Harbor", "tech house", { spotify_id: "mock-late-checkout" }),
  seed("warehouse-prayer", "Warehouse Prayer", "Low Tide Club", "house", { spotify_id: "mock-warehouse-prayer" }),
];

const rate = (seed_id: string, name: string, artist: string, rating: 1 | -1, spotifyId?: string): GoldenRating => ({
  seed_id,
  pick_key: trackKey(name, artist),
  pick_spotify_id: spotifyId ?? null,
  pick_name: name,
  pick_artist: artist,
  rating,
});

/**
 * Fixture ratings in the owner's voice: tech house that DJs play together is
 * 👍; the production regressions (Radiohead, a stream upload, the remix inside
 * Track 1, off-style tracks) are 👎.
 */
export const MOCK_GOLDEN_RATINGS: GoldenRating[] = [
  rate("dont-believe-it", "Static Bloom", "Kilo Harbor", 1),
  rate("dont-believe-it", "Late Checkout", "Kilo Harbor", 1),
  rate("dont-believe-it", "Pressure Point", "Oto Ferro", 1),
  rate("dont-believe-it", "Hold The Floor", "Duskline", 1),
  rate("dont-believe-it", "Concrete Bloom", "Mara Vey", 1),
  rate("dont-believe-it", "Everything In Its Right Place", "Radiohead", -1),
  rate("dont-believe-it", "Reality", "Lost Frequencies", -1),
  rate("dont-believe-it", "Witch Doctor (Hot Since 82 Remix)", "John Summit", -1),
  rate("dont-believe-it", "Sin Retorno", "Rey De Reyes", -1),
  rate("concrete-bloom", "Late Checkout", "Kilo Harbor", 1),
  rate("concrete-bloom", "Static Bloom", "Kilo Harbor", 1),
  rate("concrete-bloom", "Fever Logic", "Mara Vey", 1),
  rate("concrete-bloom", "Pressure Point", "Oto Ferro", 1),
  rate("concrete-bloom", "DON'T BELIEVE IT", "John Summit", 1),
  rate("concrete-bloom", "Everything In Its Right Place", "Radiohead", -1),
  rate("concrete-bloom", "Untitled Tool", "Unknown Producer", -1),
  rate("late-checkout", "Static Bloom", "Kilo Harbor", 1),
  rate("late-checkout", "Concrete Bloom", "Mara Vey", 1),
  rate("late-checkout", "Hold The Floor", "Duskline", 1),
  rate("late-checkout", "DON'T BELIEVE IT", "John Summit", 1),
  rate("late-checkout", "Second Wind", "Low Tide Club", 1),
  rate("late-checkout", "Paper Satellites", "Duskline", -1),
  rate("warehouse-prayer", "Hold The Floor", "Duskline", 1),
  rate("warehouse-prayer", "Late Checkout", "Kilo Harbor", 1),
  rate("warehouse-prayer", "DON'T BELIEVE IT", "John Summit", 1),
  rate("warehouse-prayer", "Concrete Bloom", "Mara Vey", 1),
  rate("warehouse-prayer", "Sin Retorno", "Rey De Reyes", -1),
];

/** The engine must not score below this on the fixture golden set (`golden.test.ts`). */
export const MOCK_GOLDEN_BASELINE = 0.8;

export interface SeedScore {
  seed_id: string;
  picks: Array<{ key: string; name: string; artist: string; rating: 1 | -1 | null }>;
  liked: number;
  disliked: number;
  unrated: number;
  /** liked − disliked, as shares of the top `GOLDEN_K`. */
  score: number;
}

export interface GoldenScore {
  /** Mean of per-seed scores over seeds with at least one rating, −1…1. */
  score: number;
  /** Shares of all scored picks. */
  liked: number;
  disliked: number;
  unrated: number;
  seeds: number;
  perSeed: SeedScore[];
}

/** Score the engine's picks per seed against the ratings. Seeds with no ratings at all are skipped. */
export function scoreGolden(
  results: Array<{ seed_id: string; picks: Array<{ name: string; artist: string }> }>,
  ratings: GoldenRating[]
): GoldenScore {
  const bySeed = new Map<string, Map<string, 1 | -1>>();
  for (const r of ratings) {
    if (!bySeed.has(r.seed_id)) bySeed.set(r.seed_id, new Map());
    bySeed.get(r.seed_id)!.set(r.pick_key, r.rating);
  }
  const perSeed = results.flatMap((result): SeedScore[] => {
    const rated = bySeed.get(result.seed_id);
    if (!rated) return [];
    const picks = result.picks.slice(0, GOLDEN_K).map((p) => {
      const key = trackKey(p.name, p.artist);
      return { key, name: p.name, artist: p.artist, rating: rated.get(key) ?? null };
    });
    const count = (rating: 1 | -1 | null) => picks.filter((p) => p.rating === rating).length;
    const liked = count(1);
    const disliked = count(-1);
    return [{ seed_id: result.seed_id, picks, liked, disliked, unrated: count(null), score: (liked - disliked) / GOLDEN_K }];
  });
  const total = perSeed.reduce((n, s) => n + s.picks.length, 0) || 1;
  const sum = (field: "liked" | "disliked" | "unrated") => perSeed.reduce((n, s) => n + s[field], 0) / total;
  return {
    score: perSeed.length ? Math.round((perSeed.reduce((n, s) => n + s.score, 0) / perSeed.length) * 100) / 100 : 0,
    liked: sum("liked"),
    disliked: sum("disliked"),
    unrated: sum("unrated"),
    seeds: perSeed.length,
    perSeed,
  };
}

/** One line for a PR: "Golden set: +0.78 (4 seeds, 12 picks: 83% 👍, 0% 👎, 17% unrated)". */
export function formatGoldenScore(result: GoldenScore): string {
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const picks = result.perSeed.reduce((n, s) => n + s.picks.length, 0);
  const sign = result.score > 0 ? "+" : "";
  return `Golden set: ${sign}${result.score.toFixed(2)} (${result.seeds} seeds, ${picks} picks: ${pct(result.liked)} 👍, ${pct(result.disliked)} 👎, ${pct(result.unrated)} unrated)`;
}
