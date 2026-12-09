import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { SPOTIFY_ID, parseJson } from "@/lib/http/zod-route";
import { limitRoute } from "@/lib/rate-limit";
import { getCachedTrackRowsByIds } from "@/lib/tracks-cache";

/**
 * `POST /api/tracks/analysis` `{ spotify_ids }` → cached BPM/key per id
 * (`tracks_cache` only; no provider calls) for the favorites list. At most
 * 500 ids; checked with Zod (400 `{ error }`); rate limited per IP with the
 * features policy (`lib/rate-limit.ts`): 429 with `Retry-After`.
 */
const bodySchema = z.object({ spotify_ids: z.array(SPOTIFY_ID).max(500, "At most 500 ids at once") });

export async function POST(request: NextRequest) {
  const parsed = await parseJson(request, bodySchema);
  if ("response" in parsed) return parsed.response;
  const limited = limitRoute(request, "features");
  if (limited) return limited;

  try {
    const rowsById = await getCachedTrackRowsByIds(parsed.data.spotify_ids);
    const tracks = Object.fromEntries(
      [...rowsById.entries()].map(([id, row]) => [id, { bpm: row.bpm, musical_key: row.musical_key, camelot_label: row.camelot_label }])
    );
    return NextResponse.json({ tracks });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
