import { NextRequest, NextResponse } from "next/server";
import { isGigId, parseJsonBody, withGigsDb } from "@/lib/gigs/http";
import { updateGigSchema } from "@/lib/gigs/model";
import { deleteGig, getGig, updateGig } from "@/lib/gigs/store";
import { readVisitorClientId } from "@/lib/visitor-id";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const notFound = () => NextResponse.json({ error: "Gig not found" }, { status: 404 });

/** One gig with its linked sets. */
export async function GET(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const clientId = readVisitorClientId(request);
  if (!clientId || !isGigId(id)) return notFound();
  return withGigsDb(async (db) => NextResponse.json({ gig: await getGig(db, clientId, id) }));
}

/** Edit fields, change the stage, or link/unlink a saved set (`link_set_id`, `unlink_set_id`). */
export async function PATCH(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const clientId = readVisitorClientId(request);
  if (!clientId || !isGigId(id)) return notFound();
  const parsed = await parseJsonBody(request, updateGigSchema);
  if ("response" in parsed) return parsed.response;
  return withGigsDb(async (db) => NextResponse.json({ gig: await updateGig(db, clientId, id, parsed.data) }));
}

/** Deletes the gig; its linked sets stay saved and are unlinked. */
export async function DELETE(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const clientId = readVisitorClientId(request);
  if (!clientId || !isGigId(id)) return notFound();
  return withGigsDb(async (db) => NextResponse.json({ deleted: true, ...(await deleteGig(db, clientId, id)) }));
}
