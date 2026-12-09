import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseCrowdState } from "@/lib/crowd/protocol";
import { screensSeen } from "@/lib/crowd/screens";
import { publishCrowdState } from "@/lib/crowd/store";
import { parseJsonBody, withGigsDb } from "@/lib/gigs/http";
import { isUuid } from "@/lib/perform/model";
import { readVisitor } from "@/lib/account/visitor";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const bodySchema = z.object({ state: z.unknown() });

/**
 * The DJ screen publishes what crowd screens on other devices show (a
 * `CrowdState`) and its heartbeat: `{ state }` → `{ screens }`, how many
 * crowd screens polled lately (`lib/crowd/screens.ts`).
 */
export async function PUT(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isUuid(id)) return NextResponse.json({ error: "Session not found" }, { status: 404 });
  const parsed = await parseJsonBody(request, bodySchema);
  if ("response" in parsed) return parsed.response;
  const state = parseCrowdState(parsed.data.state);
  if (!state) return NextResponse.json({ error: "state: not a crowd state" }, { status: 400 });
  return withGigsDb(async (db) => {
    await publishCrowdState(db, clientId, id, state);
    return NextResponse.json({ screens: screensSeen(id) });
  });
}
