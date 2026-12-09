import { NextRequest, NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/gigs/http";
import { guestFrom, withGuestDb } from "@/lib/requests/http";
import { reactSchema } from "@/lib/requests/model";
import { reactGuest } from "@/lib/requests/store";
import { isShareToken } from "@/lib/share-tokens";

interface RouteContext {
  params: Promise<{ token: string }>;
}

/**
 * Crowd tap reactions from the request page: `{ counts: { fire, ice, hands } }`
 * (a batch of at most five taps each) → `{ reactions }`, the room's totals
 * for the playing track. 409 when nothing is playing, 429 when too fast.
 */
export async function POST(request: NextRequest, context: RouteContext) {
  const { token } = await context.params;
  if (!isShareToken(token)) return NextResponse.json({ error: "This link has expired." }, { status: 404 });
  const parsed = await parseJsonBody(request, reactSchema);
  if ("response" in parsed) return parsed.response;
  return withGuestDb(async (db) => NextResponse.json(await reactGuest(db, token, guestFrom(request, token), parsed.data.counts)));
}
