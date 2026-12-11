import { NextResponse } from "next/server";
import { personalSeeds, spotifyErrorResponse } from "@/lib/spotify-user";

/**
 * The DJ's recent + top Spotify tracks as recommendation seeds (BPM and key
 * from `tracks_cache` where known), for personalized suggestions such as the
 * recs engine's bridges. 401 `not_connected` without a connection.
 */
export async function GET() {
  try {
    return NextResponse.json({ seeds: await personalSeeds() }, { headers: { "cache-control": "private, no-store" } });
  } catch (err) {
    return spotifyErrorResponse(err, "seeds");
  }
}
