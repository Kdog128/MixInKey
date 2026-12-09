import { NextRequest, NextResponse } from "next/server";
import { parseJsonBody, withGigsDb } from "@/lib/gigs/http";
import { appendEventsSchema, isUuid } from "@/lib/perform/model";
import { appendEvents } from "@/lib/perform/store";
import { readVisitor } from "@/lib/account/visitor";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * Logs a batch of events (up to 100) for the caller's session: `{ events }`
 * → `{ saved }`. Event ids come from the browser; one already logged is
 * left as it was, so Perform mode can retry a batch safely.
 */
export async function POST(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isUuid(id)) return NextResponse.json({ error: "Session not found" }, { status: 404 });
  const parsed = await parseJsonBody(request, appendEventsSchema);
  if ("response" in parsed) return parsed.response;
  return withGigsDb(async (db) => NextResponse.json({ saved: await appendEvents(db, clientId, id, parsed.data.events) }));
}
