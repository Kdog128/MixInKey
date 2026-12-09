import { NextRequest, NextResponse } from "next/server";
import { advanceRun, isUuid, notFound, withDigDb } from "@/lib/dig/http";
import { digRunScope, runInBackground } from "@/lib/dig/schedule";
import { getRun } from "@/lib/dig/store";
import { readVisitor } from "@/lib/account/visitor";

// Seconds this route may run, its `after()` work included (a static literal: Next reads it at build time).
export const maxDuration = 60;

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * The research worker's step: answers 202 at once, then (after the
 * response) claims the run, works up to ~40 s and asks for the next step if
 * it isn't done. Scoped to the run's visitor; ticking a finished or claimed
 * run does nothing. A claimed visitor id needs its account's session or the
 * worker's proof for this run (`lib/dig/schedule.ts`).
 */
export async function POST(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  // The worker's own self-fetch carries a proof for this run instead of the account cookie.
  const { clientId, denied } = await readVisitor(request, undefined, { workerScope: digRunScope(id) });
  if (denied) return denied;
  if (!clientId || !isUuid(id)) return notFound("Research run");
  return withDigDb(async (db) => {
    const run = await getRun(db, clientId, id);
    const active = run.status === "queued" || run.status === "running";
    if (active) runInBackground(() => advanceRun(db, request.nextUrl.origin, clientId, id));
    return NextResponse.json({ accepted: active, status: run.status }, { status: active ? 202 : 200 });
  });
}
