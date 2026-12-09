import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseJsonBody, withGigsDb } from "@/lib/gigs/http";
import { isUuid } from "@/lib/perform/model";
import { nowPlayingSchema } from "@/lib/requests/model";
import { closeRequests, publishNowPlaying, requestLink, sessionQueue } from "@/lib/requests/store";
import { readVisitorClientId } from "@/lib/visitor-id";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const notFound = () => NextResponse.json({ error: "Session not found" }, { status: 404 });

async function owner(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const clientId = readVisitorClientId(request);
  return clientId && isUuid(id) ? { id, clientId } : null;
}

/** The DJ's request queue: `{ pending, reactions, position }` — pending requests oldest first, and the crowd's taps on now playing. */
export async function GET(request: NextRequest, context: RouteContext) {
  const who = await owner(request, context);
  if (!who) return notFound();
  return withGigsDb(async (db) => NextResponse.json(await sessionQueue(db, who.clientId, who.id), { headers: { "Cache-Control": "no-store" } }));
}

const openSchema = z.object({ rotate: z.boolean().optional() }).optional();

/** Opens requests: `{ rotate? }` → `{ token, path }`, the guest page's link (minted on first ask; a fresh one revokes the old). */
export async function POST(request: NextRequest, context: RouteContext) {
  const who = await owner(request, context);
  if (!who) return notFound();
  const parsed = await parseJsonBody(request, openSchema);
  if ("response" in parsed) return parsed.response;
  return withGigsDb(async (db) => {
    const token = await requestLink(db, who.clientId, who.id, { rotate: parsed.data?.rotate === true });
    return NextResponse.json({ token, path: `/request/${token}` });
  });
}

/** Closes requests: the guest page's link stops working. */
export async function DELETE(request: NextRequest, context: RouteContext) {
  const who = await owner(request, context);
  if (!who) return notFound();
  return withGigsDb(async (db) => {
    await closeRequests(db, who.clientId, who.id);
    return NextResponse.json({ ok: true });
  });
}

/** What guests see playing (and where their reactions go): `{ now: { position, track, show } | null }`. */
export async function PUT(request: NextRequest, context: RouteContext) {
  const who = await owner(request, context);
  if (!who) return notFound();
  const parsed = await parseJsonBody(request, nowPlayingSchema);
  if ("response" in parsed) return parsed.response;
  return withGigsDb(async (db) => {
    await publishNowPlaying(db, who.clientId, who.id, parsed.data.now);
    return NextResponse.json({ ok: true });
  });
}
