import { NextRequest, NextResponse } from "next/server";
import { ACCOUNT_RETURN_PARAM } from "@/lib/account/model";
import { completeAccountLogin } from "@/lib/account/session";
import { accountsConfig } from "@/lib/account/supabase-auth";
import { oauthCallbackParams, requestOrigin } from "@/lib/spotify-oauth";

/**
 * Where the magic link and OAuth providers land (`?code=…`, PKCE). Goes back
 * to the page that started sign-in with `?account=signed_in`, or `denied` /
 * `state` / `failed` for the page to explain.
 */
export async function GET(request: NextRequest) {
  const config = accountsConfig();
  const origin = requestOrigin(request);
  if (!config.enabled || config.missing.length > 0) return NextResponse.redirect(new URL(`/settings?${ACCOUNT_RETURN_PARAM}=failed`, origin));
  const { returnTo, outcome } = await completeAccountLogin(config, oauthCallbackParams(request.nextUrl.searchParams));
  const target = new URL(returnTo, origin);
  target.searchParams.set(ACCOUNT_RETURN_PARAM, outcome);
  return NextResponse.redirect(target);
}
