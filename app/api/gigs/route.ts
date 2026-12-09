import { NextRequest, NextResponse } from "next/server";
import { parseJsonBody, withGigsDb } from "@/lib/gigs/http";
import { createGigSchema } from "@/lib/gigs/model";
import { createGig, listGigs } from "@/lib/gigs/store";
import { readVisitorClientId } from "@/lib/visitor-id";

/** The visitor's gigs, newest first, each with its linked sets. Tables: supabase/migrations/*_cycle_*.sql. */
export async function GET(request: NextRequest) {
  const clientId = readVisitorClientId(request);
  if (!clientId) return NextResponse.json({ gigs: [] });
  return withGigsDb(async (db) => NextResponse.json({ gigs: await listGigs(db, clientId) }));
}

export async function POST(request: NextRequest) {
  const clientId = readVisitorClientId(request);
  if (!clientId) return NextResponse.json({ error: "Missing client_id" }, { status: 400 });
  const parsed = await parseJsonBody(request, createGigSchema);
  if ("response" in parsed) return parsed.response;
  return withGigsDb(async (db) =>
    NextResponse.json({ gig: await createGig(db, clientId, parsed.data) }, { status: 201 })
  );
}
