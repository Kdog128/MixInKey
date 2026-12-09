import { NextRequest, NextResponse } from "next/server";
import { parseJsonBody, withGigsDb } from "@/lib/gigs/http";
import { updateSessionSchema, isUuid } from "@/lib/perform/model";
import { getSession, updateSession } from "@/lib/perform/store";
import { readVisitor } from "@/lib/account/visitor";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const notFound = () => NextResponse.json({ error: "Session not found" }, { status: 404 });

/** One session and its log: `{ session, events }`, events in time order. */
export async function GET(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isUuid(id)) return notFound();
  return withGigsDb(async (db) => NextResponse.json(await getSession(db, clientId, id)));
}

/** Ends (or pauses, or resumes) a session: `{ status, ended_at? }`. */
export async function PATCH(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isUuid(id)) return notFound();
  const parsed = await parseJsonBody(request, updateSessionSchema);
  if ("response" in parsed) return parsed.response;
  return withGigsDb(async (db) => NextResponse.json({ session: await updateSession(db, clientId, id, parsed.data) }));
}
