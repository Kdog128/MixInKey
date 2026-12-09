import { NextRequest, NextResponse } from "next/server";
import { requestOrigin, spotifyOAuthConfig } from "@/lib/spotify-oauth";
import { beginLogin } from "@/lib/spotify-session";

/**
 * Starts Spotify sign-in (authorization code + PKCE): `?return_to=/path`
 * says where to land afterwards. 404 while `SPOTIFY_OAUTH` is off; 503 with
 * the missing env var names until it's set up (`docs/SPOTIFY_SETUP.md`).
 */
export async function GET(request: NextRequest) {
  const config = spotifyOAuthConfig();
  if (!config.enabled) return NextResponse.json({ error: "Spotify sign-in is off" }, { status: 404 });
  if (config.missing.length > 0) return NextResponse.json({ error: "Spotify sign-in isn't set up on this server", missing: config.missing }, { status: 503 });
  return NextResponse.redirect(await beginLogin(config, requestOrigin(request), request.nextUrl.searchParams.get("return_to")));
}
