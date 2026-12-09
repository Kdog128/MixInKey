import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { limitRoute } from "@/lib/rate-limit";
import { SpotifySearchError, searchTracks } from "@/lib/spotify-search";

/**
 * `GET /api/spotify/search?q=…` — up to 8 tracks for the search boxes
 * (Compatibility, Set Planner, guest requests, Rekordbox import, the vibe
 * seed). Spotify with an iTunes fallback on its 429 (`x-source: itunes`),
 * cached per instance (`x-cache: hit`), see `lib/spotify-search.ts`.
 *
 * `q` shorter than 2 characters answers `{ tracks: [] }`; longer than 200 is a
 * 400. Rate limited per IP (`search` in `lib/rate-limit.ts`): 429 with
 * `Retry-After`.
 */
const querySchema = z.object({ q: z.string().trim().max(200, "q: at most 200 characters").nullable() });

export async function GET(request: NextRequest) {
  const parsed = querySchema.safeParse({ q: request.nextUrl.searchParams.get("q") });
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid query" }, { status: 400 });
  const q = parsed.data.q ?? "";
  if (q.length < 2) return NextResponse.json({ tracks: [] });

  const limited = limitRoute(request, "search");
  if (limited) return limited;

  try {
    const { tracks, source, cached } = await searchTracks(q);
    const headers: Record<string, string> = cached ? { "x-cache": "hit" } : {};
    if (source === "itunes") headers["x-source"] = "itunes";
    return NextResponse.json({ tracks }, { headers });
  } catch (err) {
    if (err instanceof SpotifySearchError) return NextResponse.json({ error: err.message }, { status: err.status >= 500 ? 502 : err.status });
    console.error("[spotify/search] Unhandled error:", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ error: err instanceof Error ? err.message : "Internal error" }, { status: 500 });
  }
}
