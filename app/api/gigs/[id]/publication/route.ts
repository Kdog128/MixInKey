import { NextRequest, NextResponse } from "next/server";
import { publicationSchema } from "@/lib/gig-feed/model";
import { deletePublication, getPublication, savePublication } from "@/lib/gig-feed/store";
import { isGigId, parseJsonBody, withGigsDb } from "@/lib/gigs/http";
import { readVisitor } from "@/lib/account/visitor";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const notFound = () => NextResponse.json({ error: "Gig not found" }, { status: 404 });

/** What the public feed shows about this gig (`publication: null` when it isn't on it). */
export async function GET(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isGigId(id)) return notFound();
  return withGigsDb(async (db) => NextResponse.json(await getPublication(db, clientId, id, request.nextUrl.origin)));
}

/** Puts the gig on the public feed, or updates what it shows. */
export async function PUT(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isGigId(id)) return notFound();
  const parsed = await parseJsonBody(request, publicationSchema);
  if ("response" in parsed) return parsed.response;
  return withGigsDb(async (db) => NextResponse.json({ publication: await savePublication(db, clientId, id, parsed.data) }));
}

/** Takes the gig off the public feed. */
export async function DELETE(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isGigId(id)) return notFound();
  return withGigsDb(async (db) => {
    await deletePublication(db, clientId, id);
    return NextResponse.json({ deleted: true });
  });
}
