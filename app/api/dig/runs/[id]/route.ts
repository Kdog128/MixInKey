import { NextRequest, NextResponse } from "next/server";
import { DIG_ROUTE_MAX_DURATION, isUuid, notFound, kickIfStalled, withDigDb } from "@/lib/dig/http";
import { toRunView } from "@/lib/dig/model";
import { getRun } from "@/lib/dig/store";
import { readVisitorClientId } from "@/lib/visitor-id";

export const maxDuration = DIG_ROUTE_MAX_DURATION;

interface RouteContext {
  params: Promise<{ id: string }>;
}

/** One research run (`ResearchRunView`). Polling it also resumes a run nobody is working on. */
export async function GET(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const clientId = readVisitorClientId(request);
  if (!clientId || !isUuid(id)) return notFound("Research run");
  return withDigDb(async (db) => {
    const run = toRunView(await getRun(db, clientId, id));
    kickIfStalled(db, request.nextUrl.origin, clientId, run);
    return NextResponse.json({ run });
  });
}
