/**
 * Serves the public gigs feed (`/feeds/<token>/gigs.json` and `.ics`): no
 * visitor header, CORS open so any site can fetch the JSON from the browser,
 * cached for a minute (never served stale, so a replaced or turned-off link,
 * or an unpublished gig, is gone within a minute), and kept out of search
 * engines. An unknown token is a 404; a database without the feed tables is
 * a 503.
 *
 * Used by `app/feeds/[token]/gigs.{json,ics}/route.ts`. Key export:
 * `serveGigFeed`.
 */
import { NextResponse, type NextRequest } from "next/server";
import { gigFeedToICal } from "@/lib/gig-feed/ical";
import { loadPublicFeed } from "@/lib/gig-feed/store";
import { GigStoreError } from "@/lib/gigs/store";
import { createSupabaseServerClient } from "@/lib/supabase";

const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "public, max-age=60, s-maxage=60",
  "X-Robots-Tag": "noindex",
};

const error = (message: string, status: number) =>
  NextResponse.json({ error: message }, { status, headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" } });

export async function serveGigFeed(request: NextRequest, token: string, format: "json" | "ics"): Promise<Response> {
  const db = createSupabaseServerClient();
  if (!db) return error("The gigs feed isn't available right now", 503);
  try {
    const feed = await loadPublicFeed(db, token, request.nextUrl.origin);
    if (!feed) return error("No gigs feed at this address. The link may have been replaced or turned off.", 404);
    if (format === "json") return NextResponse.json(feed, { headers: HEADERS });
    return new Response(gigFeedToICal(feed), {
      headers: {
        ...HEADERS,
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'inline; filename="gigs.ics"',
      },
    });
  } catch (err) {
    if (err instanceof GigStoreError && err.code === "needs_migration") return error("The gigs feed isn't available right now", 503);
    console.error("[gig-feed] Public feed failed:", err);
    return error("Internal error", 500);
  }
}
