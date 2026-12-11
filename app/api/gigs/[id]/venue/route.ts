import { NextRequest, NextResponse } from "next/server";
import { isGigId, parseJsonBody, withGigsDb } from "@/lib/gigs/http";
import { setGigVenueSchema } from "@/lib/venues/model";
import { getGigVenue, setGigVenue } from "@/lib/venues/store";
import { readVisitor } from "@/lib/account/visitor";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const notFound = () => NextResponse.json({ error: "Gig not found" }, { status: 404 });

/** The gig's venue with its profile, and the venues to pick from. */
export async function GET(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isGigId(id)) return notFound();
  return withGigsDb(async (db) => NextResponse.json(await getGigVenue(db, clientId, id)));
}

/** Sets the gig's venue (`venue_id: null` clears it). */
export async function PUT(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isGigId(id)) return notFound();
  const parsed = await parseJsonBody(request, setGigVenueSchema);
  if ("response" in parsed) return parsed.response;
  return withGigsDb(async (db) => NextResponse.json(await setGigVenue(db, clientId, id, parsed.data.venue_id)));
}
