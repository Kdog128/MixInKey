import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { SPOTIFY_ID, parseJson } from "@/lib/http/zod-route";
import { limitRoute } from "@/lib/rate-limit";
import { resolveTrackMetadataByIds } from "@/lib/track-metadata";

/**
 * `POST /api/tracks/metadata` `{ spotify_ids }` → artwork, name, artist,
 * album and duration per id (cache first, then Spotify) for favorites and the
 * Compatibility deep link. At most 500 ids (a long favorites list); checked with Zod (400
 * `{ error }`); rate limited per IP (`metadata` in `lib/rate-limit.ts`): 429
 * with `Retry-After`.
 */
const bodySchema = z.object({ spotify_ids: z.array(SPOTIFY_ID).max(500, "At most 500 ids at once") });

export async function POST(request: NextRequest) {
  const parsed = await parseJson(request, bodySchema);
  if ("response" in parsed) return parsed.response;
  const limited = limitRoute(request, "metadata");
  if (limited) return limited;

  try {
    const metadataById = await resolveTrackMetadataByIds(parsed.data.spotify_ids);
    const tracks = Object.fromEntries(
      [...metadataById.entries()].map(([id, meta]) => [
        id,
        { image: meta.image, name: meta.name, artist: meta.artist, album: meta.album, duration_ms: meta.duration_ms },
      ])
    );
    return NextResponse.json({ tracks });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
