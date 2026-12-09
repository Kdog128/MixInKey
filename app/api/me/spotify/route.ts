import { NextResponse } from "next/server";
import { clearSpotifySession, spotifyStatus } from "@/lib/spotify-session";

/** The visitor's Spotify connection: flag, setup gaps (env var names only), who's connected, missing scopes. Never tokens. */
export async function GET() {
  return NextResponse.json(await spotifyStatus(), { headers: { "cache-control": "no-store" } });
}

/** Disconnect: drops the session cookie. */
export async function DELETE() {
  await clearSpotifySession();
  return NextResponse.json(await spotifyStatus());
}
