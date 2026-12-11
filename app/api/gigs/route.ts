import { NextRequest, NextResponse } from "next/server";
import { digSummaries } from "@/lib/dig/store";
import { parseJsonBody, withGigsDb } from "@/lib/gigs/http";
import { createGigSchema } from "@/lib/gigs/model";
import { createGig, listGigs } from "@/lib/gigs/store";
import { readVisitor } from "@/lib/account/visitor";

/**
 * The visitor's gigs, newest first, each with its linked sets and its Dig
 * summary (`dig: { pool_count, researching, cover }`, or null before the Dig
 * migration). Tables: supabase/migrations/*_cycle_*.sql.
 */
export async function GET(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return NextResponse.json({ gigs: [] });
  return withGigsDb(async (db) => {
    const gigs = await listGigs(db, clientId);
    const dig = await digSummaries(db, clientId, gigs.map((gig) => gig.id));
    return NextResponse.json({ gigs: gigs.map((gig) => ({ ...gig, dig: dig.get(gig.id) ?? null })) });
  });
}

export async function POST(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return NextResponse.json({ error: "Missing client_id" }, { status: 400 });
  const parsed = await parseJsonBody(request, createGigSchema);
  if ("response" in parsed) return parsed.response;
  return withGigsDb(async (db) =>
    NextResponse.json({ gig: await createGig(db, clientId, parsed.data) }, { status: 201 })
  );
}
