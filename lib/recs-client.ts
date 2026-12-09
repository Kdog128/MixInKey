/**
 * The one adapter between the DJ set cycle (Dig's bench, later Plan) and
 * the recommendation engine the recs agent owns (`lib/recs/`). Server only.
 *
 * INTERIM ADAPTER. The recs agent will publish an official
 * `getRecommendations()` (requested on Kdog128/MixInKey#2; none posted as of
 * 2026-12-09). Until then this calls their existing published function,
 * `recommendNextTracks(seed, { providers: getProviders() })` from
 * `lib/recs/next-track.ts`, read-only: once per seed (🔥 and locked tracks
 * with a Spotify id, BPM and key; at most `MAX_SEEDS`), excluding what the
 * caller already has, and merges the picks (first seed's picks first, no
 * duplicates). Swapping in the official interface is a change to this file
 * only. It is not a second engine: no ranking or candidate generation
 * happens here, and the caller's own filters and ordering (taste, 🧊,
 * popularity, pool membership) stay in the caller (`lib/dig/rank.ts`).
 *
 * Seeds without a BPM or Camelot key can't seed `recommendNextTracks`; they
 * are skipped and reported in `skipped`, and the caller falls back (Dig
 * runs a small research query of its own, or reports that the bench
 * couldn't refill).
 *
 * Our side of the call also applies the DJ's never-play / always-play lists
 * (`lists`, `lib/graveyard/model.ts`): never-play tracks are excluded (their
 * ids go into the engine's exclude list, and any that come back anyway are
 * dropped), and picks on the always-play list or by an always-play artist
 * move to the front (stable). That is filtering by the DJ's preferences, not
 * ranking of our own; `lib/recs/` is untouched.
 *
 * Personal seeds (Phase 7): callers pass the DJ's Spotify listening
 * (`personalContext()`, `lib/spotify-user.ts`). Their most recent track with
 * a BPM and key takes the last seed slot (labelled "Your Spotify: …"), and
 * their user token goes to the engine, which reads the DJ's own playlists
 * with it. Without a connection nothing changes.
 *
 * In mock mode the engine uses its own fixture catalog (`lib/recs/mock/`),
 * so refill picks come from that catalog. Key exports: `getRecommendations`,
 * `applyTrackLists`, `seedRuns`, `RecommendationInput`, `Recommendation`,
 * `RecommendationResult`.
 */
import { recommendNextTracks } from "@/lib/recs/next-track";
import { getProviders } from "@/lib/recs/providers";
import { emptyGraveyard, graveyardIndex, type GraveyardLists } from "@/lib/graveyard/model";
import type { Track } from "@/lib/track";

const MAX_SEEDS = 3;

type Seed = Pick<Track, "spotify_id" | "title" | "artist" | "album" | "bpm" | "camelot" | "release_date">;

export interface RecommendationInput {
  /** Tracks to find more like (🔥, locked, or the set's last track). */
  seeds: Seed[];
  /** Spotify ids not to return (pool, bench, iced, already shown). */
  exclude?: Iterable<string>;
  /** Picks wanted per seed. */
  count?: number;
  /** Re-roll breadth (looser BPM, wider Last.fm). */
  widen?: boolean;
  /** The DJ's never-play / always-play lists. */
  lists?: GraveyardLists;
  /** The DJ's Spotify listening: recent/top tracks as seeds, and the token for their own playlists. */
  personal?: { userToken: string | null; seeds: Seed[] };
}

export interface Recommendation {
  spotify_id: string;
  title: string;
  artist: string;
  artwork_url: string | null;
  bpm: number;
  camelot: string;
  /** The engine's step, e.g. "playlists", "lastfm_track", "cache". */
  source: string;
  /** The engine's one line on why. */
  reason: string;
  /** Which seed it came from ("Artist — Title"). */
  seed: string;
  low_confidence: boolean;
}

export interface RecommendationResult {
  picks: Recommendation[];
  /** Seeds that couldn't be used (no Spotify id, BPM or key). */
  skipped: string[];
  /** The engine's "why nothing" messages and notes, for the log. */
  notes: string[];
}

export async function getRecommendations(input: RecommendationInput): Promise<RecommendationResult> {
  const providers = getProviders();
  const lists = input.lists ?? emptyGraveyard();
  const exclude = new Set([...(input.exclude ?? []), ...lists.never.flatMap((mark) => (mark.spotify_id ? [mark.spotify_id] : []))]);
  const picks: Recommendation[] = [];
  const notes: string[] = [];

  const { runs, skipped } = seedRuns(input.seeds, input.personal?.seeds ?? []);

  for (const { seed, label: name } of runs) {
    try {
      const outcome = await recommendNextTracks(
        {
          spotify_id: seed.spotify_id,
          bpm: seed.bpm,
          camelot: seed.camelot,
          name: seed.title,
          artist: seed.artist,
          album: seed.album || "",
          release_date: seed.release_date ?? "",
        },
        { providers, count: input.count ?? 5, exclude: [...exclude], widen: input.widen, userToken: input.personal?.userToken ?? null }
      );
      for (const pick of outcome.tracks) {
        if (exclude.has(pick.spotify_id)) continue;
        exclude.add(pick.spotify_id);
        picks.push({
          spotify_id: pick.spotify_id,
          title: pick.name,
          artist: pick.artist,
          artwork_url: pick.image,
          bpm: pick.bpm,
          camelot: pick.camelot,
          source: pick.source,
          reason: pick.reason,
          seed: name,
          low_confidence: pick.low_confidence === true,
        });
      }
      if (outcome.empty) notes.push(`${name}: ${outcome.empty.message}`);
      notes.push(...outcome.notes);
    } catch (err) {
      notes.push(`${name}: the recommendation engine failed (${err instanceof Error ? err.message : String(err)})`);
    }
  }
  return { picks: applyTrackLists(picks, lists), skipped, notes };
}

const seedName = (seed: Seed) => `${seed.artist} — ${seed.title}`;
const usable = (seed: Seed): seed is Seed & { spotify_id: string; bpm: number; camelot: string } => Boolean(seed.spotify_id && seed.bpm && seed.camelot);

/**
 * Which seeds the engine runs, in order: the caller's usable seeds (a
 * Spotify id, BPM and key), then — taking the last of `MAX_SEEDS` slots —
 * the DJ's first usable personal seed the caller didn't already pass.
 * `skipped` names the caller's unusable seeds.
 */
export function seedRuns(seeds: readonly Seed[], personal: readonly Seed[] = []) {
  const ok = seeds.filter(usable);
  const mine = personal.find((seed) => usable(seed) && !ok.some((s) => s.spotify_id === seed.spotify_id));
  const runs = [
    ...ok.slice(0, mine ? MAX_SEEDS - 1 : MAX_SEEDS).map((seed) => ({ seed, label: seedName(seed) })),
    ...(mine && usable(mine) ? [{ seed: mine, label: `Your Spotify: ${seedName(mine)}` }] : []),
  ];
  return { runs, skipped: seeds.filter((seed) => !usable(seed)).map(seedName) };
}

/** Drops never-play picks and moves always-play tracks and artists to the front, keeping the engine's order otherwise. */
export function applyTrackLists<T extends Pick<Recommendation, "spotify_id" | "title" | "artist">>(picks: readonly T[], lists: GraveyardLists): T[] {
  const index = graveyardIndex(lists);
  const kept = picks.filter((pick) => index.listOf(pick) !== "never");
  const lifted = (pick: T) => index.listOf(pick) === "always" || index.alwaysArtist(pick.artist) != null;
  return [...kept.filter(lifted), ...kept.filter((pick) => !lifted(pick))];
}
