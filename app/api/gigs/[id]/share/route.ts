import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isGigId, parseJsonBody, withGigsDb } from "@/lib/gigs/http";
import { currentShareLink, revokeShareLinks, shareLink, sharePath, type GigShareScope } from "@/lib/review/share-store";
import { readVisitor } from "@/lib/account/visitor";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const scopeSchema = z.enum(["tracklist", "pool"]);
const bodySchema = z.object({ rotate: z.boolean().optional() }).strict().optional();

const notFound = () => NextResponse.json({ error: "Gig not found" }, { status: 404 });

/** The caller's gig id and `?scope=tracklist|pool`, or the response to send instead. */
async function target(request: NextRequest, context: RouteContext): Promise<{ clientId: string; id: string; scope: GigShareScope } | { response: Response }> {
  const { id } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return { response: denied };
  if (!clientId || !isGigId(id)) return { response: notFound() };
  const scope = scopeSchema.safeParse(request.nextUrl.searchParams.get("scope"));
  if (!scope.success) return { response: NextResponse.json({ error: "scope: use tracklist or pool" }, { status: 400 }) };
  return { clientId, id, scope: scope.data };
}

const link = (scope: GigShareScope, token: string | null) => ({ scope, token, path: token ? sharePath(scope, token) : null });

/** The gig's read-only link for `?scope=`: `{ scope, token, path }` (token and path null while it's off). */
export async function GET(request: NextRequest, context: RouteContext) {
  const t = await target(request, context);
  if ("response" in t) return t.response;
  return withGigsDb(async (db) => NextResponse.json(link(t.scope, await currentShareLink(db, t.clientId, t.id, t.scope)), { headers: { "Cache-Control": "no-store" } }));
}

/** Turns the link on: `{ rotate? }` → `{ scope, token, path }` — the live link, or a fresh one with the old ones turned off when `rotate`. */
export async function POST(request: NextRequest, context: RouteContext) {
  const t = await target(request, context);
  if ("response" in t) return t.response;
  const parsed = await parseJsonBody(request, bodySchema);
  if ("response" in parsed) return parsed.response;
  return withGigsDb(async (db) => NextResponse.json(link(t.scope, await shareLink(db, t.clientId, t.id, t.scope, { rotate: parsed.data?.rotate === true }))));
}

/** Turns the link off: every live link of that scope for the gig stops working. */
export async function DELETE(request: NextRequest, context: RouteContext) {
  const t = await target(request, context);
  if ("response" in t) return t.response;
  return withGigsDb(async (db) => {
    await revokeShareLinks(db, t.clientId, t.id, t.scope);
    return NextResponse.json({ ok: true });
  });
}
