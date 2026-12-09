import { NextResponse } from "next/server";
import { getRecentlyPlayed, spotifyErrorResponse, SpotifyUserError } from "@/lib/spotify-user";

/**
 * The connected DJ's last 8 Spotify plays for the empty search box.
 * Not being connected is a normal state, not an error: `{ tracks: [],
 * connected: false }` with 200 (this answered 401 to everyone before, one
 * console error per search focus).
 */
export async function GET() {
  try {
    return NextResponse.json({ tracks: await getRecentlyPlayed(8), connected: true }, { headers: { "cache-control": "private, no-store" } });
  } catch (err) {
    if (err instanceof SpotifyUserError && (err.code === "not_connected" || err.code === "expired")) {
      return NextResponse.json({ tracks: [], connected: false, reason: err.code });
    }
    return spotifyErrorResponse(err, "recently played");
  }
}
