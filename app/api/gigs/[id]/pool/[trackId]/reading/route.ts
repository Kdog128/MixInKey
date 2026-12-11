import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseMusicalKeyString } from "@/lib/camelot";
import { isUuid, notFound, withDigDb } from "@/lib/dig/http";
import { setReading } from "@/lib/dig/pool";
import { parseJsonBody } from "@/lib/gigs/http";
import { readVisitor } from "@/lib/account/visitor";

interface RouteContext {
  params: Promise<{ id: string; trackId: string }>;
}

const bodySchema = z
  .object({
    bpm: z.number().min(40).max(250),
    /** e.g. "A minor", "Am" or "8A". */
    musical_key: z.string().trim().min(1).max(20),
  })
  .strict();

/**
 * Saves a BPM and key the DJ confirmed for a pool track (Prep: Essentia on
 * their own file, analysed in the browser; only the numbers are sent).
 * Answers `{ dig, toast: null }`.
 */
export async function POST(request: NextRequest, context: RouteContext) {
  const { id, trackId } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isUuid(id) || !isUuid(trackId)) return notFound("Track");
  const parsed = await parseJsonBody(request, bodySchema);
  if ("response" in parsed) return parsed.response;
  const key = parseMusicalKeyString(parsed.data.musical_key);
  if (!key) return NextResponse.json({ error: "musical_key: not a key MixInKey can read" }, { status: 400 });
  const bpm = Math.round(parsed.data.bpm * 10) / 10;
  return withDigDb(async (db) =>
    NextResponse.json(await setReading(db, clientId, id, trackId, { bpm, camelot: key.label, musical_key: key.musicalKey, label: "Your file (Essentia)" }))
  );
}
