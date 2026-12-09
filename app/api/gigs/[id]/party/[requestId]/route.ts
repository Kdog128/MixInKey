import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isGigId, parseJsonBody } from "@/lib/gigs/http";
import { withDigDb } from "@/lib/dig/http";
import { moderateSuggestion } from "@/lib/requests/store";
import { readVisitor } from "@/lib/account/visitor";

interface RouteContext {
  params: Promise<{ id: string; requestId: string }>;
}

const bodySchema = z.object({ action: z.enum(["approve", "reject"]) }).strict();

/**
 * The DJ moderates a party suggestion: `{ action: "approve" | "reject" }` →
 * `{ request, added, benched, skipped }`. Approving goes through Phase 2's
 * pool import (the pool stays at 50, the rest goes on the bench, tracks
 * already there are skipped).
 */
export async function POST(request: NextRequest, context: RouteContext) {
  const { id, requestId } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isGigId(id) || !isGigId(requestId)) return NextResponse.json({ error: "Suggestion not found" }, { status: 404 });
  const parsed = await parseJsonBody(request, bodySchema);
  if ("response" in parsed) return parsed.response;
  return withDigDb(async (db) => NextResponse.json(await moderateSuggestion(db, clientId, id, requestId, parsed.data.action)));
}
