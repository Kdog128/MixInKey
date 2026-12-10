import { NextRequest, NextResponse } from "next/server";
import { isGigId, parseJsonBody, withGigsDb } from "@/lib/gigs/http";
import { saveIdeaSchema } from "@/lib/mashups/model";
import { listIdeas, saveIdea } from "@/lib/mashups/store";
import { readVisitor } from "@/lib/account/visitor";

const missingVisitor = () => NextResponse.json({ error: "Missing client_id" }, { status: 400 });

/** The visitor's mashup ideas; `?gig_id=` for a gig's (saved to it or to its linked sets). */
export async function GET(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return missingVisitor();
  const gigId = request.nextUrl.searchParams.get("gig_id") ?? undefined;
  if (gigId !== undefined && !isGigId(gigId)) return NextResponse.json({ ideas: [] });
  return withGigsDb(async (db) => NextResponse.json({ ideas: await listIdeas(db, clientId, { gigId }) }));
}

/** Saves an idea to a gig, a saved set, or both. */
export async function POST(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return missingVisitor();
  const parsed = await parseJsonBody(request, saveIdeaSchema);
  if ("response" in parsed) return parsed.response;
  return withGigsDb(async (db) => NextResponse.json({ idea: await saveIdea(db, clientId, parsed.data) }, { status: 201 }));
}
