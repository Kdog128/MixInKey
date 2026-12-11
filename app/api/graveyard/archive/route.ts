import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isUuid, notFound, withDigDb } from "@/lib/dig/http";
import { parseJsonBody } from "@/lib/gigs/http";
import { loadArchive, reviveToPool, thawTrack } from "@/lib/graveyard/archive-store";
import { readVisitor } from "@/lib/account/visitor";

/** The visitor's graveyard: iced, skipped and never-played tracks, the never/always lists, and the gigs a track can come back into. */
export async function GET(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return NextResponse.json({ error: "Missing client_id" }, { status: 400 });
  return withDigDb(async (db) => NextResponse.json(await loadArchive(db, clientId)));
}

const spotifyId = z.string().trim().min(1).max(120);
const mediaUrl = z.string().max(2000).regex(/^(https?:\/\/|\/(?!\/))/);
const trackSchema = z.object({
  spotify_id: spotifyId,
  title: z.string().trim().min(1).max(300),
  artist: z.string().trim().min(1).max(300),
  mix: z.string().max(200).nullable().default(null),
  artwork_url: mediaUrl.nullable().default(null),
  bpm: z.number().gt(0).lt(400).nullable().default(null),
  camelot: z.string().regex(/^(1[0-2]|[1-9])[AB]$/).nullable().default(null),
  preview_url: mediaUrl.nullable().default(null),
  duration_ms: z.number().int().min(0).nullable().default(null),
});

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("thaw"), spotify_id: spotifyId }),
  z.object({ action: z.literal("pool"), gig_id: z.string(), track: trackSchema }),
]);

/**
 * Brings a track back: `thaw` clears its Dig 🧊s (and what they taught the
 * taste profile), `pool` adds it to one of the visitor's gigs (into the pool,
 * or the bench when the pool is full). Answers the counts and the archive.
 */
export async function POST(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return NextResponse.json({ error: "Missing client_id" }, { status: 400 });
  const parsed = await parseJsonBody(request, bodySchema);
  if ("response" in parsed) return parsed.response;
  const body = parsed.data;
  if (body.action === "pool" && !isUuid(body.gig_id)) return notFound();
  return withDigDb(async (db) => {
    const result = body.action === "thaw" ? { thawed: await thawTrack(db, clientId, body.spotify_id) } : await reviveToPool(db, clientId, body.gig_id, body.track);
    return NextResponse.json({ ...result, archive: await loadArchive(db, clientId) });
  });
}
