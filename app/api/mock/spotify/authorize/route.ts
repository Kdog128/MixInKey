/**
 * Mock mode's stand-in for accounts.spotify.com/authorize: a small consent
 * page whose Agree sends the browser back to the callback with a code that
 * carries the PKCE challenge and scopes (the mock token endpoint in
 * `lib/mock/providers/spotify.ts` checks the verifier against it), and whose
 * Cancel answers `error=access_denied` like Spotify does. 404 outside mock
 * mode; only this app's own callback is accepted as `redirect_uri`.
 */
import { NextRequest } from "next/server";
import { z } from "zod";
import { isMockMode } from "@/lib/mock/env";
import { requestOrigin } from "@/lib/spotify-oauth";

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const querySchema = z.object({
  redirect_uri: z.url(),
  code_challenge: z.string().min(1).max(256),
  code_challenge_method: z.literal("S256"),
  state: z.string().max(512).default(""),
  scope: z.string().max(1000).default(""),
});

export async function GET(request: NextRequest) {
  if (!isMockMode()) return new Response("Not found", { status: 404 });
  const query = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  const redirect = query.success ? new URL(query.data.redirect_uri) : null;
  if (!query.success || !redirect || redirect.origin !== requestOrigin(request) || redirect.pathname !== "/api/auth/callback/spotify") {
    return new Response("INVALID_CLIENT: Invalid redirect URI or PKCE parameters", { status: 400 });
  }
  const { code_challenge: challenge, state } = query.data;
  const scopes = query.data.scope.split(/\s+/).filter(Boolean);
  const back = (extra: Record<string, string>) => {
    const url = new URL(redirect);
    for (const [k, v] of Object.entries({ ...extra, state })) url.searchParams.set(k, v);
    return url.toString();
  };
  const agree = back({ code: `mock.${challenge}.${Buffer.from(scopes.join(" ")).toString("base64url")}` });
  const cancel = back({ error: "access_denied" });
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Spotify (mock) – Authorize</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#121212;color:#fff;font:15px/1.5 system-ui,sans-serif}main{width:min(26rem,calc(100vw - 2rem));padding:2rem;border-radius:1rem;background:#1f1f1f}h1{font-size:1.25rem;margin:0 0 .25rem}p{color:#b3b3b3;margin:.25rem 0 1rem}li{margin:.25rem 0}code{color:#1ed760}.row{display:flex;gap:.75rem;margin-top:1.5rem}a{flex:1;text-align:center;padding:.75rem;border-radius:999px;font-weight:700;text-decoration:none}.ok{background:#1ed760;color:#000}.no{border:1px solid #727272;color:#fff}</style></head>
<body><main><h1>Spotify (mock)</h1><p>MixInKey would like to connect to your Spotify account. This page only exists in mock mode.</p>
<ul>${scopes.map((s) => `<li><code>${escape(s)}</code></li>`).join("")}</ul>
<div class="row"><a class="no" href="${escape(cancel)}">Cancel</a><a class="ok" href="${escape(agree)}">Agree</a></div></main></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
