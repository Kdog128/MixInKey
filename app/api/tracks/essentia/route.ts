import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseMusicalKeyString } from "@/lib/camelot";
import { SPOTIFY_ID, parseJson } from "@/lib/http/zod-route";
import { limitRoute } from "@/lib/rate-limit";
import { markEssentiaResolved, saveCachedTrackAnalysis } from "@/lib/tracks-cache";
import type { AudioAnalysis } from "@/lib/audio-analysis";

/**
 * `POST /api/tracks/essentia` — the browser's Essentia result for a track
 * (BPM + key from its preview), or `failed: true`, saved to `tracks_cache`.
 * Checked with Zod (400 `{ error }`: a Spotify id, a positive BPM, a key string);
 * rate limited per IP with the features policy (`lib/rate-limit.ts`): 429
 * with `Retry-After`. A result without a readable BPM + key is saved as a
 * negative entry, as before.
 */
const bodySchema = z.object({
  spotify_id: SPOTIFY_ID,
  artist: z.string().trim().max(500).nullish(),
  title: z.string().trim().max(500).nullish(),
  artwork_url: z.string().max(2048).nullish(),
  bpm: z.number().finite().positive().max(1000).nullish(),
  musical_key: z.string().trim().max(32).nullish(),
  failed: z.boolean().nullish(),
});

const emptyFail: AudioAnalysis = {
  bpm: null,
  musicalKey: null,
  camelot: null,
  source: null,
  popularity: null,
  genres: [],
};

export async function POST(request: NextRequest) {
  const parsed = await parseJson(request, bodySchema);
  if ("response" in parsed) return parsed.response;
  const limited = limitRoute(request, "features");
  if (limited) return limited;
  const body = parsed.data;

  try {
    const spotifyId = body.spotify_id;
    const track = {
      spotify_id: spotifyId,
      artist: body.artist ?? "",
      title: body.title ?? "",
      artwork_url: body.artwork_url ?? null,
    };

    const bpm = body.bpm != null ? Math.round(body.bpm) : null;
    const musicalKey = body.musical_key || null;
    const camelot = musicalKey ? parseMusicalKeyString(musicalKey) : null;

    if (body.failed || bpm == null || !musicalKey || !camelot) {
      await saveCachedTrackAnalysis(track, emptyFail, {
        completedLookup: true,
        essentiaAttempted: true,
      });
      return NextResponse.json({ ok: true, cached: "negative" });
    }

    const analysis: AudioAnalysis = {
      bpm,
      musicalKey: camelot.musicalKey ?? musicalKey,
      camelot,
      source: "essentia",
      popularity: null,
      genres: [],
    };

    markEssentiaResolved(spotifyId);
    await saveCachedTrackAnalysis(track, analysis, { completedLookup: true });
    return NextResponse.json({ ok: true, cached: "essentia", analysis });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
