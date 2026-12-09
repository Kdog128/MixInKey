import { NextRequest, NextResponse } from "next/server";
import { parseJsonBody, withGigsDb } from "@/lib/gigs/http";
import { isUuid } from "@/lib/perform/model";
import { decideSchema } from "@/lib/requests/model";
import { decideRequest } from "@/lib/requests/store";
import { readVisitor } from "@/lib/account/visitor";

interface RouteContext {
  params: Promise<{ id: string; requestId: string }>;
}

/** The DJ accepts, dismisses or marks a request played: `{ status, score?, score_detail? }` → `{ request }`. */
export async function PATCH(request: NextRequest, context: RouteContext) {
  const { id, requestId } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isUuid(id) || !isUuid(requestId)) return NextResponse.json({ error: "Request not found" }, { status: 404 });
  const parsed = await parseJsonBody(request, decideSchema);
  if ("response" in parsed) return parsed.response;
  return withGigsDb(async (db) => NextResponse.json({ request: await decideRequest(db, clientId, requestId, parsed.data, { session_id: id }) }));
}
