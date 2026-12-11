import { NextRequest, NextResponse } from "next/server";
import { withGigsDb } from "@/lib/gigs/http";
import { SHARE_GONE_MESSAGE } from "@/lib/review/share";
import { readShare } from "@/lib/review/share-store";
import { isShareToken } from "@/lib/share-tokens";

interface RouteContext {
  params: Promise<{ token: string }>;
}

const gone = () => NextResponse.json({ error: SHARE_GONE_MESSAGE, code: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });

/**
 * Public, read-only: what a share link opens — `{ kind: "tracklist",
 * tracklist }` for a `/t/<token>` link or `{ kind: "pool", pool }` for a
 * `/s/<token>` link (`ShareView`, `lib/review/share.ts`), read through the
 * migrations' security definer functions. Never client ids, row ids, notes,
 * guests or requests. 404 `{ error, code: "not_found" }` for an unknown,
 * revoked or expired token (one message, so a link can't be probed for
 * whether it ever existed); 503 `needs_migration` before the database update.
 * Not cached, so turning a link off takes effect at once.
 */
export async function GET(_request: NextRequest, context: RouteContext) {
  const { token } = await context.params;
  if (!isShareToken(token)) return gone();
  return withGigsDb(async (db) => {
    const view = await readShare(db, token);
    return view ? NextResponse.json(view, { headers: { "Cache-Control": "no-store" } }) : gone();
  });
}
