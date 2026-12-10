import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { crowdRealtimeAvailable } from "@/lib/crowd/realtime-config";
import { crowdToken, revokeCrowdTokens } from "@/lib/crowd/store";
import { parseJsonBody, withGigsDb } from "@/lib/gigs/http";
import { isUuid } from "@/lib/perform/model";
import { readVisitorClientId } from "@/lib/visitor-id";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const bodySchema = z.object({ rotate: z.boolean().optional() }).optional();

const notFound = () => NextResponse.json({ error: "Session not found" }, { status: 404 });

/**
 * The session's read-only crowd link for another device: `{ rotate? }` →
 * `{ token, path, realtime }` — the live token (minted on first ask), or a
 * fresh one with the old ones revoked when `rotate`.
 */
export async function POST(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const clientId = readVisitorClientId(request);
  if (!clientId || !isUuid(id)) return notFound();
  const parsed = await parseJsonBody(request, bodySchema);
  if ("response" in parsed) return parsed.response;
  return withGigsDb(async (db) => {
    const token = await crowdToken(db, clientId, id, { rotate: parsed.data?.rotate === true });
    return NextResponse.json({ token, path: `/crowd/${token}`, realtime: crowdRealtimeAvailable() });
  });
}

/** Stops sharing: every live crowd link of the session stops working. */
export async function DELETE(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const clientId = readVisitorClientId(request);
  if (!clientId || !isUuid(id)) return notFound();
  return withGigsDb(async (db) => {
    await revokeCrowdTokens(db, clientId, id);
    return NextResponse.json({ ok: true });
  });
}
