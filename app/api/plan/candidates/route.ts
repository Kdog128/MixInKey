import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseJsonBody } from "@/lib/gigs/http";
import { emptyGraveyard } from "@/lib/graveyard/model";
import { loadGraveyard } from "@/lib/graveyard/store";
import { getRecommendations } from "@/lib/recs-client";
import { personalContext } from "@/lib/spotify-user";
import { createSupabaseServerClient } from "@/lib/supabase";
import { readVisitor } from "@/lib/account/visitor";
import { limitRoute } from "@/lib/rate-limit";

const seed = z.object({
  spotify_id: z.string().trim().min(1).max(120),
  title: z.string().trim().max(300),
  artist: z.string().trim().max(300),
  album: z.string().max(300).default(""),
  bpm: z.number().gt(0).lt(400).nullable(),
  camelot: z.string().max(4).nullable(),
  release_date: z.string().max(10).nullable().default(null),
});

const bodySchema = z
  .object({
    seeds: z.array(seed).min(1).max(3),
    exclude: z.array(z.string().max(120)).max(500).default([]),
    count: z.number().int().min(1).max(10).default(6),
  })
  .strict();

/**
 * Candidates for Plan from the recommendation engine, through the one
 * adapter (`lib/recs-client.ts`): the set's last track for "Tracks that would
 * fit your set", or both sides of a rough transition for gap filling. The
 * engine finds them (cache, Last.fm similar tracks, playlists); the planner
 * ranks and filters them (`lib/plan/fits.ts`, `lib/plan/gap-fill.ts`).
 * The visitor's never-play / always-play lists ride along (the adapter drops
 * and lifts on our side); without a client id or the Dig tables they're
 * empty. With Spotify connected, the DJ's listening rides along too (one
 * personal seed and their token, `personalContext`). Answers
 * `{ picks, skipped, notes }`.
 */
export async function POST(request: NextRequest) {
  const parsed = await parseJsonBody(request, bodySchema);
  if ("response" in parsed) return parsed.response;
  const { seeds, exclude, count } = parsed.data;
  const limited = limitRoute(request, "candidates");
  if (limited) return limited;
  try {
    const [lists, personal] = await Promise.all([visitorLists(request), personalContext()]);
    return NextResponse.json(await getRecommendations({ seeds, exclude, count, lists, personal }));
  } catch (err) {
    console.warn("[plan] recommendation engine failed:", err);
    return NextResponse.json({ error: "The recommendation engine didn't answer", picks: [], skipped: [], notes: [] }, { status: 502 });
  }
}

async function visitorLists(request: NextRequest) {
  // A claimed id without its account's session gets no lists (the picks still come).
  const { clientId } = await readVisitor(request);
  const db = clientId ? createSupabaseServerClient() : null;
  if (!clientId || !db) return emptyGraveyard();
  return loadGraveyard(db, clientId).catch((err) => {
    console.warn("[plan] couldn't load the never/always lists:", err);
    return emptyGraveyard();
  });
}
