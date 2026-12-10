/**
 * Test fixture: a gig with a researched-looking pool and bench built straight
 * from the mock catalog (no research run), for reaction/bench/route tests.
 */
import { artistLine, MOCK_TRACKS, type MockTrack } from "@/lib/mock/catalog";
import { mockArtworkUrl } from "@/lib/mock/artwork";
import type { Db } from "@/lib/dig/store";

const row = (track: MockTrack, position: number) => ({
  spotify_id: track.id,
  title: track.title,
  artist: artistLine(track),
  album: track.album.name,
  bpm: track.bpm,
  camelot: track.camelot.label,
  musical_key: track.camelot.musicalKey,
  energy: track.energy,
  danceability: track.danceability,
  genres: track.genres,
  popularity: track.popularity,
  release_date: track.album.releaseDate,
  artwork_url: mockArtworkUrl(track.album.id, "300"),
  confidence: "high",
  confidence_score: 1,
  reason: "Fits the brief",
  position,
});

/** A gig for `clientId` with `poolSize` pool tracks and `benchSize` bench tracks (catalog order). */
export async function seedDugGig(db: Db, clientId: string, { poolSize = 50, benchSize = 10 } = {}) {
  const { data, error } = await db
    .from("gigs")
    .insert({ client_id: clientId, name: "Dug gig", brief: "Afro house and UK garage rooftop", brief_settings: { genres: ["Afro House"], popularity: 50 } })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  const gigId = String((data as { id: string }).id);
  const tracks = MOCK_TRACKS.filter((t) => t.missing.size === 0);
  const pool = tracks.slice(0, poolSize).map((t, i) => ({ client_id: clientId, gig_id: gigId, ...row(t, i) }));
  const bench = tracks.slice(poolSize, poolSize + benchSize).map((t, i) => ({ client_id: clientId, gig_id: gigId, ...row(t, i), origin: "research", rank_score: 1 - i / 100 }));
  if (pool.length) await db.from("gig_pool_tracks").insert(pool);
  if (bench.length) await db.from("gig_bench_tracks").insert(bench);
  return gigId;
}
