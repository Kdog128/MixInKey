import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isUuid, notFound, withDigDb } from "@/lib/dig/http";
import { setLocked } from "@/lib/dig/pool";
import { parseJsonBody } from "@/lib/gigs/http";
import { readVisitor } from "@/lib/account/visitor";

interface RouteContext {
  params: Promise<{ id: string; trackId: string }>;
}

const bodySchema = z.object({ locked: z.boolean() }).strict();

/** Locks or unlocks a pool track (locked: can't be skipped or iced; kept on re-dig). Answers `{ dig, toast: null }`. */
export async function POST(request: NextRequest, context: RouteContext) {
  const { id, trackId } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isUuid(id) || !isUuid(trackId)) return notFound("Track");
  const parsed = await parseJsonBody(request, bodySchema);
  if ("response" in parsed) return parsed.response;
  return withDigDb(async (db) => NextResponse.json(await setLocked(db, clientId, id, trackId, parsed.data.locked)));
}
