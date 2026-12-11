import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { beginAccountLogin } from "@/lib/account/session";
import { accountsConfig, AuthError } from "@/lib/account/supabase-auth";
import { requestOrigin } from "@/lib/spotify-oauth";
import { limitRoute } from "@/lib/rate-limit";

/**
 * Starts account sign-in (Supabase Auth, PKCE). `POST { email, return_to? }`
 * emails a magic link (mock mode answers the link as `mock_link`);
 * `GET ?provider=google&return_to=/settings` redirects to an OAuth provider
 * from `ACCOUNT_OAUTH_PROVIDERS`. 404 while `ACCOUNTS` is off; 503 with the
 * missing env var names until it's set up (`docs/ACCOUNTS_SETUP.md`).
 */
function ready() {
  const config = accountsConfig();
  if (!config.enabled) return { error: NextResponse.json({ error: "Accounts are off" }, { status: 404 }) };
  if (config.missing.length > 0) return { error: NextResponse.json({ error: "Accounts aren't set up on this server", missing: config.missing }, { status: 503 }) };
  return { config };
}

export async function GET(request: NextRequest) {
  const { config, error } = ready();
  if (!config) return error;
  const provider = request.nextUrl.searchParams.get("provider") ?? "";
  if (!config.providers.includes(provider)) return NextResponse.json({ error: "Unknown sign-in provider" }, { status: 400 });
  const start = await beginAccountLogin(config, requestOrigin(request), { provider }, request.nextUrl.searchParams.get("return_to"));
  return start.kind === "redirect" ? NextResponse.redirect(start.url) : NextResponse.json({ error: "Unexpected sign-in flow" }, { status: 500 });
}

const bodySchema = z.object({ email: z.email().max(254), return_to: z.string().max(200).optional() });

export async function POST(request: NextRequest) {
  const { config, error } = ready();
  if (!config) return error;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  const limited = limitRoute(request, "signInEmail", { key: parsed.data.email });
  if (limited) return limited;
  try {
    const start = await beginAccountLogin(config, requestOrigin(request), { email: parsed.data.email }, parsed.data.return_to ?? null);
    return NextResponse.json({ sent: true, mock_link: start.kind === "sent" ? start.mockLink : null });
  } catch (err) {
    if (err instanceof AuthError && err.status === 429) return NextResponse.json({ error: "Too many sign-in emails just now. Wait a minute and try again." }, { status: 429 });
    if (err instanceof AuthError && err.status === 400) return NextResponse.json({ error: "Supabase didn't accept that email address." }, { status: 400 });
    console.warn("[accounts] Magic link failed:", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ error: "Couldn't send the sign-in email. Try again in a minute." }, { status: 502 });
  }
}
