import { NextRequest, NextResponse } from "next/server";
import { advanceRun, DIG_ROUTE_MAX_DURATION, isUuid, notFound, withDigDb } from "@/lib/dig/http";
import { runInBackground } from "@/lib/dig/schedule";
import { getRun } from "@/lib/dig/store";
import { readVisitorClientId } from "@/lib/visitor-id";

export const maxDuration = DIG_ROUTE_MAX_DURATION;

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * The research worker's step: answers 202 at once, then (after the
 * response) claims the run, works up to ~40 s and asks for the next step if
 * it isn't done. Scoped to the run's visitor; ticking a finished or claimed
 * run does nothing.
 */
export async function POST(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const clientId = readVisitorClientId(request);
  if (!clientId || !isUuid(id)) return notFound("Research run");
  return withDigDb(async (db) => {
    const run = await getRun(db, clientId, id);
    const active = run.status === "queued" || run.status === "running";
    if (active) runInBackground(() => advanceRun(db, request.nextUrl.origin, clientId, id));
    return NextResponse.json({ accepted: active, status: run.status }, { status: active ? 202 : 200 });
  });
}
