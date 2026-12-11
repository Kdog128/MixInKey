import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { badRequest } from "@/lib/http/zod-route";
import { limitRoute } from "@/lib/rate-limit";
import { getRecentCachedArtworkUrls } from "@/lib/tracks-cache";

/**
 * `GET /api/tracks/artwork-wall?limit=1…500` (default 500) → recent cached
 * artwork URLs for the mosaic background. `limit` is checked with Zod (400
 * `{ error }`); rate limited per IP with the metadata policy
 * (`lib/rate-limit.ts`): 429 with `Retry-After` (the mosaic keeps what it has).
 */
const querySchema = z.object({ limit: z.coerce.number().int().min(1).max(500).default(500) });

export async function GET(request: NextRequest) {
  const parsed = querySchema.safeParse({ limit: request.nextUrl.searchParams.get("limit") ?? undefined });
  if (!parsed.success) return badRequest(parsed.error);
  const limited = limitRoute(request, "metadata");
  if (limited) return limited;

  try {
    const artwork_urls = await getRecentCachedArtworkUrls(parsed.data.limit);
    return NextResponse.json({ artwork_urls, count: artwork_urls.length, unique_count: artwork_urls.length });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Internal error";
    console.error("[artwork-wall] API error:", msg);
    return NextResponse.json({ error: msg, artwork_urls: [], count: 0, unique_count: 0 }, { status: 500 });
  }
}
