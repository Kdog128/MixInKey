import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseQuery } from "@/lib/gigs/http";
import { hybridArtistPool, hybridPlaceholderPool } from "@/lib/placeholder-pool";
import { createSupabaseServerClient } from "@/lib/supabase";

/** How many recent cache rows to mix in. */
const CACHE_ROWS = 120;

/**
 * Recent cache rows a provider vouched for (`source` set): every visitor sees
 * these as placeholder text, and a row with no source holds only what a
 * request said about a track id nobody could find.
 */
async function recentCacheRows(): Promise<{ title: string | null; artist: string | null }[]> {
  const db = createSupabaseServerClient();
  if (!db) return [];
  try {
    const { data, error } = await db
      .from("tracks_cache")
      .select("title, artist")
      .not("title", "is", null)
      .not("artist", "is", null)
      .not("source", "is", null)
      .order("cached_at", { ascending: false })
      .limit(CACHE_ROWS);
    if (error) {
      console.warn("[placeholders] tracks_cache read failed:", error.message);
      return [];
    }
    return (data ?? []) as { title: string | null; artist: string | null }[];
  } catch (err) {
    console.warn("[placeholders] tracks_cache read error:", err);
    return [];
  }
}

/**
 * The hybrid placeholder pool (`lib/placeholder-pool.ts`): recent
 * `tracks_cache` tracks mixed with the hard-coded seed pool, which is also
 * the fallback when the cache can't be read. `?kind=artists` gives artist
 * names instead of tracks. Answers `{ tracks }` or `{ artists }`.
 */
const querySchema = z.object({ kind: z.enum(["tracks", "artists"]).default("tracks") });

export async function GET(request: NextRequest) {
  const query = parseQuery(request, querySchema);
  if ("response" in query) return query.response;
  const rows = await recentCacheRows();
  const body = query.data.kind === "artists" ? { artists: hybridArtistPool(rows) } : { tracks: hybridPlaceholderPool(rows) };
  return NextResponse.json(body, { headers: { "Cache-Control": "public, max-age=300" } });
}
