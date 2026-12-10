import { NextRequest, NextResponse } from "next/server";
import { isGigId, parseJsonBody, withGigsDb } from "@/lib/gigs/http";
import { updateVenueSchema } from "@/lib/venues/model";
import { getVenueDetail, updateVenue } from "@/lib/venues/store";
import { readVisitor } from "@/lib/account/visitor";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const notFound = () => NextResponse.json({ error: "Venue not found" }, { status: 404 });

/** The venue, its gigs, what reviewed gigs taught, and the profile briefs use. */
export async function GET(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isGigId(id)) return notFound();
  return withGigsDb(async (db) => NextResponse.json(await getVenueDetail(db, clientId, id)));
}

/** Edit the venue or the DJ's read of the room; `archived: true` hides it from lists. */
export async function PATCH(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isGigId(id)) return notFound();
  const parsed = await parseJsonBody(request, updateVenueSchema);
  if ("response" in parsed) return parsed.response;
  return withGigsDb(async (db) => NextResponse.json({ venue: await updateVenue(db, clientId, id, parsed.data) }));
}
