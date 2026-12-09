import { NextRequest, NextResponse } from "next/server";
import { parseJsonBody, withGigsDb } from "@/lib/gigs/http";
import { createSessionSchema, isUuid } from "@/lib/perform/model";
import { createSession, listSessions } from "@/lib/perform/store";
import { readVisitor } from "@/lib/account/visitor";

/** The visitor's perform sessions, newest first (`?gig=<id>` for one gig's): `{ sessions }` with plan length and event count. */
export async function GET(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return NextResponse.json({ sessions: [] });
  const gig = request.nextUrl.searchParams.get("gig");
  if (gig != null && !isUuid(gig)) return NextResponse.json({ error: "gig: not a gig id" }, { status: 400 });
  return withGigsDb(async (db) => NextResponse.json({ sessions: await listSessions(db, clientId, { gigId: gig }) }));
}

/**
 * Starts a session (Perform mode sends it when the set starts). The id comes
 * from the browser, so a retried request answers the same session; its gig
 * and saved set must be the caller's (404 otherwise).
 */
export async function POST(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return NextResponse.json({ error: "Missing visitor id" }, { status: 400 });
  const parsed = await parseJsonBody(request, createSessionSchema);
  if ("response" in parsed) return parsed.response;
  return withGigsDb(async (db) => NextResponse.json({ session: await createSession(db, clientId, parsed.data) }, { status: 201 }));
}
