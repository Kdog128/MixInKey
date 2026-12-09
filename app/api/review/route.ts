import { NextRequest, NextResponse } from "next/server";
import { withGigsDb } from "@/lib/gigs/http";
import { reviewOverview } from "@/lib/review/patterns-store";
import { readVisitor } from "@/lib/account/visitor";

/**
 * `/review`'s data: the visitor's played and reviewed gigs with a summary of
 * each set, and the patterns across them with their insight cards
 * (`{ gigs, patterns, insights }`).
 */
export async function GET(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return NextResponse.json({ error: "Missing client_id" }, { status: 400 });
  return withGigsDb(async (db) => NextResponse.json(await reviewOverview(db, clientId)));
}
