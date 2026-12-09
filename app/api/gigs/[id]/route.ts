import { NextRequest, NextResponse } from "next/server";
import { digForGigPage } from "@/lib/dig/http";
import { isGigId, parseJsonBody, withGigsDb } from "@/lib/gigs/http";
import { updateGigSchema } from "@/lib/gigs/model";
import { deleteGig, getGig, updateGig } from "@/lib/gigs/store";
import { readVisitor } from "@/lib/account/visitor";

// Polling this route may resume a Dig research run in `after()`; seconds it may run (a literal: Next reads it at build time).
export const maxDuration = 60;

interface RouteContext {
  params: Promise<{ id: string }>;
}

const notFound = () => NextResponse.json({ error: "Gig not found" }, { status: 404 });

/**
 * One gig with its linked sets, plus its Dig state: `{ gig, dig }` where
 * `dig` is the pool, bench and latest research run (`DigView`, polled every
 * 2.5 s while `dig.poll`), or `dig: null` with `dig_error` when Dig can't
 * load (its migration not applied yet) — the gig itself still loads.
 */
export async function GET(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isGigId(id)) return notFound();
  return withGigsDb(async (db) => {
    const gig = await getGig(db, clientId, id);
    return NextResponse.json({ gig, ...(await digForGigPage(db, request.nextUrl.origin, clientId, id)) });
  });
}

/** Edit fields, change the stage, or link/unlink a saved set (`link_set_id`, `unlink_set_id`). */
export async function PATCH(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isGigId(id)) return notFound();
  const parsed = await parseJsonBody(request, updateGigSchema);
  if ("response" in parsed) return parsed.response;
  return withGigsDb(async (db) => NextResponse.json({ gig: await updateGig(db, clientId, id, parsed.data) }));
}

/** Deletes the gig; its linked sets stay saved and are unlinked. */
export async function DELETE(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isGigId(id)) return notFound();
  return withGigsDb(async (db) => NextResponse.json({ deleted: true, ...(await deleteGig(db, clientId, id)) }));
}
