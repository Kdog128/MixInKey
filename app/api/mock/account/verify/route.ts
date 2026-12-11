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
import { z } from "zod";
import { ACCOUNT_CALLBACK_PATH } from "@/lib/account/session";
import { isMockMode } from "@/lib/mock/env";
import { mockAuthCode } from "@/lib/mock/providers/supabase-auth";
import { requestOrigin } from "@/lib/spotify-oauth";

const querySchema = z
  .object({
    redirect_to: z.url(),
    challenge: z.string().min(1).max(256),
    email: z.email().max(320).optional(),
    provider: z.string().regex(/^[a-z0-9_-]{1,32}$/).optional(),
  })
  .refine((q) => q.email || q.provider);

export async function GET(request: NextRequest) {
  if (!isMockMode()) return new Response("Not found", { status: 404 });
  const query = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  const redirect = query.success ? new URL(query.data.redirect_to) : null;
  if (!query.success || !redirect || redirect.origin !== requestOrigin(request) || redirect.pathname !== ACCOUNT_CALLBACK_PATH) {
    return new Response("Invalid magic link", { status: 400 });
  }
  const { challenge, email, provider } = query.data;
  redirect.searchParams.set("code", mockAuthCode(challenge, email ?? `${provider}.dj@example.com`));
  return NextResponse.redirect(redirect);
}
