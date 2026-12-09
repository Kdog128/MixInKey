import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseJsonBody, withGigsDb } from "@/lib/gigs/http";
import { isUuid } from "@/lib/perform/model";
import { nowPlayingSchema } from "@/lib/requests/model";
import { closeRequests, publishNowPlaying, requestLink, sessionQueue } from "@/lib/requests/store";
import { readVisitor } from "@/lib/account/visitor";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const notFound = () => NextResponse.json({ error: "Session not found" }, { status: 404 });

async function owner(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  return clientId && isUuid(id) ? { id, clientId } : notFound();
}

/**
 * The DJ's request queue: `{ pending, reactions, position, server_time }` — pending requests oldest first, the crowd's
 * taps on now playing, and this server's clock (so "3 min ago" holds on a device whose clock is off).
 */
export async function GET(request: NextRequest, context: RouteContext) {
  const who = await owner(request, context);
  if (who instanceof Response) return who;
  return withGigsDb(async (db) =>
    NextResponse.json({ ...(await sessionQueue(db, who.clientId, who.id)), server_time: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } })
  );
}

const openSchema = z.object({ rotate: z.boolean().optional() }).optional();

/** Opens requests: `{ rotate? }` → `{ token, path }`, the guest page's link (minted on first ask; a fresh one revokes the old). */
export async function POST(request: NextRequest, context: RouteContext) {
  const who = await owner(request, context);
  if (who instanceof Response) return who;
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
  if (who instanceof Response) return who;
  return withGigsDb(async (db) => {
    await closeRequests(db, who.clientId, who.id);
    return NextResponse.json({ ok: true });
  });
}

/** What guests see playing (and where their reactions go): `{ now: { position, track, show } | null }`. */
export async function PUT(request: NextRequest, context: RouteContext) {
  const who = await owner(request, context);
  if (who instanceof Response) return who;
  const parsed = await parseJsonBody(request, nowPlayingSchema);
  if ("response" in parsed) return parsed.response;
  return withGigsDb(async (db) => {
    await publishNowPlaying(db, who.clientId, who.id, parsed.data.now);
    return NextResponse.json({ ok: true });
  });
}
