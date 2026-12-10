/**
 * Runs the engine for golden seeds: finds each seed on Spotify (or uses its
 * known id), reads its BPM and key, and asks `getRecommendations` for What's
 * Next picks with the seed's pair, exactly as the Compatibility card does.
 */
import { getRecommendations, type RankedTrack } from "@/lib/recs/engine";
import { GOLDEN_K, scoreGolden, type GoldenRating, type GoldenScore, type GoldenSeed } from "@/lib/recs/lab/golden";
import type { RecsProviders } from "@/lib/recs/providers";

export interface SeedRun {
  seed_id: string;
  /** The seed as found on Spotify, or null with `error` when it couldn't be. */
  resolved: { spotify_id: string; name: string; artist: string; bpm: number; camelot: string } | null;
  picks: RankedTrack[];
  error?: string;
}

async function resolve(seed: GoldenSeed, providers: RecsProviders) {
  const found = seed.spotify_id ? null : await providers.searchTrack(seed.title, seed.artist);
  const id = seed.spotify_id ?? found?.id;
  if (!id) return null;
  const meta = found ?? (await providers.trackMetadata(id));
  const known = (await providers.cachedAnalysis([id])).get(id);
  const analysis = known?.camelot && known.bpm != null ? known : await providers.lookupAnalysis(id);
  if (!meta || !analysis.camelot || analysis.bpm == null) return null;
  return { spotify_id: id, name: meta.name, artist: meta.artist, album: meta.album, bpm: analysis.bpm, camelot: analysis.camelot.label };
}

/** What's Next for a seed: the `GOLDEN_K` picks DJs see, which the lab shows and the score uses. */
export async function runSeed(seed: GoldenSeed, providers: RecsProviders): Promise<SeedRun> {
  const resolved = await resolve(seed, providers).catch(() => null);
  if (!resolved) return { seed_id: seed.id, resolved: null, picks: [], error: "Not found on Spotify, or no BPM and key yet." };
  const paired = seed.paired_with;
  const pairedId = paired?.spotify_id ?? (paired ? (await providers.searchTrack(paired.title, paired.artist).catch(() => null))?.id : undefined);
  const result = await getRecommendations(
    {
      mode: "next",
      seeds: [resolved],
      count: GOLDEN_K,
      context: paired ? { pairedWith: { spotify_id: pairedId ?? `golden:${seed.id}:pair`, name: paired.title, artist: paired.artist, album: paired.album } } : {},
    },
    { providers }
  );
  const { album: _album, ...shown } = resolved;
  return { seed_id: seed.id, resolved: shown, picks: result.tracks };
}

/** Run every seed (a few at a time, to stay inside the Spotify budget) and score the top picks. */
export async function scoreEngine(
  seeds: GoldenSeed[],
  ratings: GoldenRating[],
  providers: RecsProviders
): Promise<{ score: GoldenScore; runs: SeedRun[] }> {
  const runs: SeedRun[] = [];
  for (let i = 0; i < seeds.length; i += 3) {
    // The same run as the lab shows (`runSeed`), so the score is for exactly the picks the owner rated.
    runs.push(...(await Promise.all(seeds.slice(i, i + 3).map((s) => runSeed(s, providers)))));
  }
  return { score: scoreGolden(runs.map((r) => ({ seed_id: r.seed_id, picks: r.picks })), ratings), runs };
}
