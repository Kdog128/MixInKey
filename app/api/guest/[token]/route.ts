import { NextRequest, NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/gigs/http";
import { guestFrom, withGuestDb } from "@/lib/requests/http";
import { guestSubmitSchema } from "@/lib/requests/model";
import { guestView, submitGuest } from "@/lib/requests/store";
import { isShareToken } from "@/lib/share-tokens";

interface RouteContext {
  params: Promise<{ token: string }>;
}

const gone = () => NextResponse.json({ error: "This link has expired or was turned off. Ask the DJ for the new one." }, { status: 404, headers: { "Cache-Control": "no-store" } });

/** The guest page (no login): what's playing, the gig's name, and this guest's own requests with their status. */
export async function GET(request: NextRequest, context: RouteContext) {
  const { token } = await context.params;
  if (!isShareToken(token)) return gone();
  return withGuestDb(async (db) => NextResponse.json(await guestView(db, token, guestFrom(request, token))));
}

/**
 * A guest requests a track (request link) or suggests one for the party
 * (party link): `{ track, guest_name?, message? }` → 201 `{ request }`, or
 * 200 `{ request, duplicate: true }` when it's already on the list; 422 for
 * strong language, 429 (with `Retry-After`) when they're going too fast.
 */
export async function POST(request: NextRequest, context: RouteContext) {
  const { token } = await context.params;
  if (!isShareToken(token)) return gone();
  const parsed = await parseJsonBody(request, guestSubmitSchema);
  if ("response" in parsed) return parsed.response;
  return withGuestDb(async (db) => {
    const { request: saved, duplicate } = await submitGuest(db, token, guestFrom(request, token), parsed.data);
    const { id, status, track } = saved;
    // Guests get their request back, not the DJ's score or anyone else's details.
    return NextResponse.json({ request: { id, status, name: track.name, artist: track.artist }, duplicate }, { status: duplicate ? 200 : 201 });
  });
}
