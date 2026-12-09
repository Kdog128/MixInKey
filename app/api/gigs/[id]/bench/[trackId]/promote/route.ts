import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { TOASTS } from "@/lib/dig/copy";
import { isUuid, notFound, withDigDb } from "@/lib/dig/http";
import { POOL_SIZE } from "@/lib/dig/model";
import { promoteFromBench } from "@/lib/dig/pool";
import { parseJsonBody } from "@/lib/gigs/http";
import { readVisitor } from "@/lib/account/visitor";

interface RouteContext {
  params: Promise<{ id: string; trackId: string }>;
}

const bodySchema = z.object({ index: z.number().int().min(0).max(POOL_SIZE).optional() }).strict();

/**
 * Moves a bench track into the pool at `index` (drop target) or the end
 * ("+ Pool"). A full pool benches its last unlocked, un-🔥'd track: the
 * answer then has `demoted` and the "Pool stays at 50" toast. Errors carry a
 * destructive "Could not add" toast; 409 `pool_full` when nothing can move.
 */
export async function POST(request: NextRequest, context: RouteContext) {
  const { id, trackId } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isUuid(id) || !isUuid(trackId)) return notFound("Track");
  const parsed = await parseJsonBody(request, bodySchema);
  if ("response" in parsed) return parsed.response;
  return withDigDb(async (db) => NextResponse.json(await promoteFromBench(db, clientId, id, trackId, parsed.data.index)), TOASTS.addFailed);
}
