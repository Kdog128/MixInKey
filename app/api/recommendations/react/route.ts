import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withDigDb } from "@/lib/dig/http";
import { parseJsonBody } from "@/lib/gigs/http";
import { primaryArtist } from "@/lib/recs/normalize";
import { recordReaction } from "@/lib/recs/personal";
import { getProviders } from "@/lib/recs/providers";
import { readVisitor } from "@/lib/account/visitor";

/**
 * 🔥/🧊 on a recommended track (What's Next, Bridge), or `reaction: null` to
 * take it back. Recorded like a Dig reaction (`track_reactions` + the learned
 * taste in `taste_profiles`), so it steers What's Next, Dig and the Taste page.
 */

const text = z.string().trim().min(1).max(300);
const bodySchema = z
  .object({
    track: z.object({ spotify_id: text.max(64), name: text, artist: text }),
    reaction: z.enum(["fire", "ice"]).nullable(),
  })
  .strict();

export async function POST(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return NextResponse.json({ error: "Missing client_id" }, { status: 400 });
  const parsed = await parseJsonBody(request, bodySchema);
  if ("response" in parsed) return parsed.response;
  const { track, reaction } = parsed.data;

  // Styles to learn from: the track's own genres, else its lead artist's.
  const providers = getProviders();
  const own = (await providers.trackGenres([track.spotify_id]).catch(() => new Map<string, string[]>())).get(track.spotify_id);
  const genres = own?.length ? own : await providers.artistGenres(primaryArtist(track.artist)).catch(() => []);

  return withDigDb(async (db) => {
    await recordReaction(db, clientId, { ...track, genres }, reaction);
    return NextResponse.json({ reaction });
  });
}
