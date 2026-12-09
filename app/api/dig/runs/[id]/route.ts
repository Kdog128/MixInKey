import { NextRequest, NextResponse } from "next/server";
import { isUuid, notFound, kickIfStalled, withDigDb } from "@/lib/dig/http";
import { toRunView } from "@/lib/dig/model";
import { getRun } from "@/lib/dig/store";
import { readVisitor } from "@/lib/account/visitor";

// Seconds this route may run, its `after()` work included (a static literal: Next reads it at build time).
export const maxDuration = 60;

interface RouteContext {
  params: Promise<{ id: string }>;
}

/** One research run (`ResearchRunView`). Polling it also resumes a run nobody is working on. */
export async function GET(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isUuid(id)) return notFound("Research run");
  return withDigDb(async (db) => {
    const run = toRunView(await getRun(db, clientId, id));
    kickIfStalled(db, request.nextUrl.origin, clientId, run);
    return NextResponse.json({ run });
  });
}
