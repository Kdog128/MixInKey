import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withDigDb } from "@/lib/dig/http";
import { parseJsonBody } from "@/lib/gigs/http";
import { emptyGraveyard } from "@/lib/graveyard/model";
import { loadGraveyard, setTrackMark } from "@/lib/graveyard/store";
import { readVisitorClientId } from "@/lib/visitor-id";

/** The visitor's never-play / always-play lists (empty without a client id). */
export async function GET(request: NextRequest) {
  const clientId = readVisitorClientId(request);
  if (!clientId) return NextResponse.json(emptyGraveyard());
  return withDigDb(async (db) => NextResponse.json(await loadGraveyard(db, clientId)));
}

const text = (max: number) => z.string().trim().min(1).max(max);
const trackSchema = z
  .object({
    spotify_id: z.string().max(64).nullish(),
    title: text(300),
    artist: text(300),
    mix: z.string().max(200).nullish(),
    album: z.string().max(300).nullish(),
    bpm: z.number().finite().nullish(),
    camelot: z.string().max(4).nullish(),
    musical_key: z.string().max(32).nullish(),
    artwork_url: z.url().max(2000).nullish(),
    preview_url: z.url().max(2000).nullish(),
    genres: z.array(z.string().max(80)).max(12).nullish(),
    duration_ms: z.number().int().nonnegative().nullish(),
  })
  .strip();

const bodySchema = z.object({
  track: trackSchema,
  list: z.enum(["never", "always"]).nullable(),
  context: z.enum(["pool", "bench", "set", "perform", "review", "graveyard"]),
});

/** Puts a track on the never-play or always-play list (off the other), or clears it with `list: null`; answers the lists. */
export async function PUT(request: NextRequest) {
  const clientId = readVisitorClientId(request);
  if (!clientId) return NextResponse.json({ error: "Missing client_id" }, { status: 400 });
  const parsed = await parseJsonBody(request, bodySchema);
  if ("response" in parsed) return parsed.response;
  return withDigDb(async (db) => NextResponse.json(await setTrackMark(db, clientId, parsed.data)));
}
