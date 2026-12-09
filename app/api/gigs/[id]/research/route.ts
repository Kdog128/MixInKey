import { NextRequest, NextResponse } from "next/server";
import { advanceRun, isUuid, notFound, withDigDb } from "@/lib/dig/http";
import { startResearch } from "@/lib/dig/research";
import { runInBackground } from "@/lib/dig/schedule";
import { loadDigView } from "@/lib/dig/store";
import { readVisitor } from "@/lib/account/visitor";
import { limitRoute } from "@/lib/rate-limit";

// Seconds this route may run, its `after()` work included (a static literal: Next reads it at build time).
export const maxDuration = 60;

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * Starts research for the gig ("Build the 50", or "Re-dig (keeps 🔒 + 🔥)"
 * once it has a pool) and returns `{ run, cached, dig }`: 201 when a run was
 * created (a brief-cache hit has `cached: true`), 200 with the active run
 * when one is already going. Errors: 400 `no_brief`, 503 `no_key`, 429
 * `cap_visitor` / `cap_global` (all `paused: true` except no_brief), 429
 * `rate_limited` (too many starts from one IP, `lib/rate-limit.ts`), 404,
 * 503 `needs_migration`. The first worker step runs after the response.
 */
export async function POST(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isUuid(id)) return notFound();
  const limited = limitRoute(request, "research");
  if (limited) return limited;
  return withDigDb(async (db) => {
    const { run, created, cached } = await startResearch(db, clientId, id);
    if (run.active) runInBackground(() => advanceRun(db, request.nextUrl.origin, clientId, run.id));
    return NextResponse.json({ run, cached, dig: await loadDigView(db, clientId, id) }, { status: created ? 201 : 200 });
  });
}
