import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isGigId, parseJsonBody, withGigsDb } from "@/lib/gigs/http";
import { closeParty, partyLink, partyQueue } from "@/lib/requests/store";
import { readVisitor } from "@/lib/account/visitor";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const notFound = () => NextResponse.json({ error: "Gig not found" }, { status: 404 });

async function owner(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  return clientId && isGigId(id) ? { id, clientId } : notFound();
}

/** The gig's party playlist for the DJ: `{ token, path, suggestions }` (token null while the link is off). */
export async function GET(request: NextRequest, context: RouteContext) {
  const who = await owner(request, context);
  if (who instanceof Response) return who;
  return withGigsDb(async (db) => {
    const { token, suggestions } = await partyQueue(db, who.clientId, who.id);
    return NextResponse.json({ token, path: token ? `/party/${token}` : null, suggestions }, { headers: { "Cache-Control": "no-store" } });
  });
}

const openSchema = z.object({ rotate: z.boolean().optional() }).optional();

/** Opens the party playlist link: `{ rotate? }` → `{ token, path }`. */
export async function POST(request: NextRequest, context: RouteContext) {
  const who = await owner(request, context);
  if (who instanceof Response) return who;
  const parsed = await parseJsonBody(request, openSchema);
  if ("response" in parsed) return parsed.response;
  return withGigsDb(async (db) => {
    const token = await partyLink(db, who.clientId, who.id, { rotate: parsed.data?.rotate === true });
    return NextResponse.json({ token, path: `/party/${token}` });
  });
}

/** Turns the party playlist link off. */
export async function DELETE(request: NextRequest, context: RouteContext) {
  const who = await owner(request, context);
  if (who instanceof Response) return who;
  return withGigsDb(async (db) => {
    await closeParty(db, who.clientId, who.id);
    return NextResponse.json({ ok: true });
  });
}
