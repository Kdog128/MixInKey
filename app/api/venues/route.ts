import { NextRequest, NextResponse } from "next/server";
import { parseJsonBody, withGigsDb } from "@/lib/gigs/http";
import { createVenueSchema } from "@/lib/venues/model";
import { createVenue, listVenueSummaries } from "@/lib/venues/store";
import { readVisitorClientId } from "@/lib/visitor-id";

/** The visitor's venues with what each has seen (`?archived=1` includes archived ones). Seeds the residencies once. */
export async function GET(request: NextRequest) {
  const clientId = readVisitorClientId(request);
  if (!clientId) return NextResponse.json({ venues: [] });
  const archived = request.nextUrl.searchParams.get("archived") === "1";
  return withGigsDb(async (db) => NextResponse.json({ venues: await listVenueSummaries(db, clientId, { archived }) }));
}

export async function POST(request: NextRequest) {
  const clientId = readVisitorClientId(request);
  if (!clientId) return NextResponse.json({ error: "Missing client_id" }, { status: 400 });
  const parsed = await parseJsonBody(request, createVenueSchema);
  if ("response" in parsed) return parsed.response;
  return withGigsDb(async (db) => NextResponse.json({ venue: await createVenue(db, clientId, parsed.data) }, { status: 201 }));
}
