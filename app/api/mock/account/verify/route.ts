/**
 * Mock mode's stand-in for clicking the magic link in the email (or coming
 * back from an OAuth provider): redirects to the app's callback with a code
 * that carries the PKCE challenge and who signed in, which the mock Supabase
 * Auth token endpoint (`lib/mock/providers/supabase-auth.ts`) checks against
 * the verifier. `?email=` for a magic link, `?provider=` for a provider
 * (signs in as `<provider>.dj@example.com`). 404 outside mock mode; only this
 * app's own callback is accepted as `redirect_to`.
 */
import { NextRequest, NextResponse } from "next/server";
import { ACCOUNT_CALLBACK_PATH } from "@/lib/account/session";
import { isMockMode } from "@/lib/mock/env";
import { mockAuthCode } from "@/lib/mock/providers/supabase-auth";
import { requestOrigin } from "@/lib/spotify-oauth";

export async function GET(request: NextRequest) {
  if (!isMockMode()) return new Response("Not found", { status: 404 });
  const params = request.nextUrl.searchParams;
  const redirect = URL.canParse(params.get("redirect_to") ?? "") ? new URL(params.get("redirect_to")!) : null;
  const challenge = params.get("challenge") ?? "";
  const email = params.get("email") ?? (params.get("provider") ? `${params.get("provider")}.dj@example.com` : "");
  if (!redirect || redirect.origin !== requestOrigin(request) || redirect.pathname !== ACCOUNT_CALLBACK_PATH || !challenge || !email) {
    return new Response("Invalid magic link", { status: 400 });
  }
  redirect.searchParams.set("code", mockAuthCode(challenge, email));
  return NextResponse.redirect(redirect);
}
