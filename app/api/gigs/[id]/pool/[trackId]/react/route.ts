import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { TOASTS } from "@/lib/dig/copy";
import { advanceRun, isUuid, notFound, withDigDb } from "@/lib/dig/http";
import { reactToTrack } from "@/lib/dig/pool";
import { runInBackground } from "@/lib/dig/schedule";
import { parseJsonBody } from "@/lib/gigs/http";
import { readVisitor } from "@/lib/account/visitor";

// Seconds this route may run, its `after()` work included (a static literal: Next reads it at build time).
export const maxDuration = 60;

interface RouteContext {
  params: Promise<{ id: string; trackId: string }>;
}

const bodySchema = z.object({ reaction: z.enum(["fire", "keep", "skip", "ice"]).nullable() }).strict();

/**
 * 🔥 / 👍 / 👎 / 🧊 on a pool track (`reaction: null` takes back a 🔥/👍).
 * Answers `{ dig, toast, replacement?, refill_run_id? }`; errors carry a
 * destructive `toast` ("Could not apply reaction"). 409 `locked` for
 * skipping or icing a locked track.
 */
export async function POST(request: NextRequest, context: RouteContext) {
  const { id, trackId } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isUuid(id) || !isUuid(trackId)) return notFound("Track");
  const parsed = await parseJsonBody(request, bodySchema);
  if ("response" in parsed) return parsed.response;
  return withDigDb(async (db) => {
    const result = await reactToTrack(db, clientId, id, trackId, parsed.data.reaction);
    const refill = result.refill_run_id;
    if (refill) runInBackground(() => advanceRun(db, request.nextUrl.origin, clientId, refill));
    return NextResponse.json(result);
  }, TOASTS.reactionFailed);
}
