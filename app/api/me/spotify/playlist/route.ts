import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseJsonBody } from "@/lib/gigs/http";
import { exportPlaylist, spotifyErrorResponse } from "@/lib/spotify-user";
import { limitRoute } from "@/lib/rate-limit";

const bodySchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    description: z.string().trim().max(300).default(""),
    tracks: z
      .array(z.object({ spotify_id: z.string().max(120).nullable(), title: z.string().max(300), artist: z.string().max(300) }))
      .min(1)
      .max(1000),
  })
  .strict();

/** Exports a set or pool to a new public playlist on the DJ's Spotify: `{ id, url, name, added, missing }`. */
export async function POST(request: NextRequest) {
  const parsed = await parseJsonBody(request, bodySchema);
  if ("response" in parsed) return parsed.response;
  const limited = limitRoute(request, "playlist");
  if (limited) return limited;
  try {
    return NextResponse.json(await exportPlaylist(parsed.data));
  } catch (err) {
    return spotifyErrorResponse(err, "playlist export");
  }
}
