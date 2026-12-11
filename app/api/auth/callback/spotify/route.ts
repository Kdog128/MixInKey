import { NextRequest, NextResponse } from "next/server";
import { oauthCallbackParams, requestOrigin, spotifyOAuthConfig } from "@/lib/spotify-oauth";
import { completeLogin } from "@/lib/spotify-session";

/**
 * Spotify's redirect after consent. Lands back on the page that started
 * sign-in with `?spotify=connected`, or `denied` / `state` / `not_allowlisted`
 * / `failed` for the page to explain.
 */
export async function GET(request: NextRequest) {
  const config = spotifyOAuthConfig();
  const origin = requestOrigin(request);
  if (!config.enabled || config.missing.length > 0) return NextResponse.redirect(new URL("/settings?spotify=failed", origin));
  const outcome = await completeLogin(config, oauthCallbackParams(request.nextUrl.searchParams));
  const target = new URL(outcome.returnTo, origin);
  target.searchParams.set("spotify", outcome.ok ? "connected" : outcome.reason);
  return NextResponse.redirect(target);
}
