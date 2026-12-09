import { NextRequest, NextResponse } from "next/server";
import { isGigId, parseJsonBody, withGigsDb } from "@/lib/gigs/http";
import { reviewGigSchema } from "@/lib/gigs/model";
import { feedTaste } from "@/lib/review/patterns-store";
import { loadGigReview, saveGigReview } from "@/lib/review/store";
import { readVisitor } from "@/lib/account/visitor";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const notFound = () => NextResponse.json({ error: "Gig not found" }, { status: 404 });

/**
 * The gig's post-set review: `{ gig, session, runs, review, log, links }` —
 * the review built from its latest ended Perform-mode set (`review: null`
 * when nothing was played), `log: "needs_migration"` when the perform log
 * can't be read on this site yet, and the SoundCloud/Hypeddit pages research
 * found for the gig's tracks (by Spotify id).
 */
export async function GET(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isGigId(id)) return notFound();
  return withGigsDb(async (db) => NextResponse.json(await loadGigReview(db, clientId, id)));
}

/**
 * Saves the rating (1–5) and notes; the gig moves to reviewed, and what the
 * visitor's played sets now show feeds their taste profile (`learned.sets`).
 * Answers `{ gig, learned }` (`learned: false` when there's too little to
 * learn from yet or the taste table isn't there).
 */
export async function PUT(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isGigId(id)) return notFound();
  const parsed = await parseJsonBody(request, reviewGigSchema);
  if ("response" in parsed) return parsed.response;
  return withGigsDb(async (db) => {
    const gig = await saveGigReview(db, clientId, id, parsed.data);
    return NextResponse.json({ gig, learned: await feedTaste(db, clientId) });
  });
}
