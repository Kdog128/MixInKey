import { NextResponse, type NextRequest } from "next/server";
import { limitRoute } from "@/lib/rate-limit";
import { getRecentlyPlayed, spotifyErrorResponse, SpotifyUserError } from "@/lib/spotify-user";

/**
 * The connected DJ's last 8 Spotify plays for the empty search box.
 * Not being connected is a normal state, not an error: `{ tracks: [],
 * connected: false }` with 200 (this answered 401 to everyone before, one
 * console error per search focus). No input to validate; rate limited per IP
 * with the metadata policy (`lib/rate-limit.ts`): 429 with `Retry-After`
 * (the search box then just shows no recent plays).
 */
export async function GET(request: NextRequest) {
  const limited = limitRoute(request, "metadata");
  if (limited) return limited;
  try {
    return NextResponse.json({ tracks: await getRecentlyPlayed(8), connected: true }, { headers: { "cache-control": "private, no-store" } });
  } catch (err) {
    if (err instanceof SpotifyUserError && (err.code === "not_connected" || err.code === "expired")) {
      return NextResponse.json({ tracks: [], connected: false, reason: err.code });
    }
    return spotifyErrorResponse(err, "recently played");
  }
}
