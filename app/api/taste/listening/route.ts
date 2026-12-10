import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { TOASTS } from "@/lib/dig/copy";
import { withDigDb } from "@/lib/dig/http";
import { getTaste, patchLearned } from "@/lib/dig/store";
import { applyListening, LASTFM_PERIODS, LISTENING_SOURCES, listeningSignals, tasteBody, type ListeningSignals } from "@/lib/dig/taste";
import { parseJsonBody } from "@/lib/gigs/http";
import { fetchLastfmTopArtists } from "@/lib/lastfm-user";
import { getTopArtists, spotifyErrorResponse } from "@/lib/spotify-user";
import { readVisitor } from "@/lib/account/visitor";
import { limitRoute } from "@/lib/rate-limit";

const bodySchema = z.discriminatedUnion("source", [
  z
    .object({
      source: z.literal("lastfm"),
      username: z.string().trim().regex(/^[A-Za-z0-9][\w.-]{1,29}$/, "That isn't a Last.fm username"),
      period: z.enum(LASTFM_PERIODS).default("12month"),
    })
    .strict(),
  z.object({ source: z.literal("spotify"), period: z.enum(["short_term", "medium_term", "long_term"]).default("medium_term") }).strict(),
]);

const STATUS = { no_key: 503, not_found: 404, failed: 502 } as const;

/** Fetches one source's top artists → `{ signals }`, or `{ response }` with `{ error, code }`. */
async function sync(body: z.infer<typeof bodySchema>): Promise<{ signals: ListeningSignals } | { response: Response }> {
  if (body.source === "spotify") {
    try {
      const artists = await getTopArtists(body.period);
      if (artists.length === 0) return { response: NextResponse.json({ error: "Spotify has no top artists for you yet. Listen a little more, then update.", code: "empty" }, { status: 422 }) };
      return { signals: listeningSignals("spotify", { artists, period: body.period }) };
    } catch (err) {
      return { response: spotifyErrorResponse(err, "top artists") };
    }
  }
  const result = await fetchLastfmTopArtists(body.username, body.period);
  if (!result.ok) return { response: NextResponse.json({ error: result.message, code: result.error }, { status: STATUS[result.error] }) };
  if (result.artists.length === 0) {
    return { response: NextResponse.json({ error: `${result.username} has no scrobbles in that period. Try a longer one.`, code: "empty" }, { status: 422 }) };
  }
  return { signals: listeningSignals("lastfm", { artists: result.artists, period: result.period, username: result.username }) };
}

/**
 * Syncs a listening source into the taste profile's learned signals
 * (`learned.listening`, `lib/dig/taste.ts`), replacing what that source
 * gave before: `{ source: "lastfm", username, period }` (Last.fm
 * `user.getTopArtists`) or `{ source: "spotify", period? }` (the connected
 * DJ's `/me/top/artists`, `lib/spotify-user.ts`). Answers the taste body with
 * a toast; failures are `{ error, code }` — 503 `no_key`, 404 `not_found`,
 * 422 `empty`, 502 `failed`, and Spotify's 401/403/429 codes.
 */
export async function POST(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return NextResponse.json({ error: "Missing client_id" }, { status: 400 });
  const parsed = await parseJsonBody(request, bodySchema);
  if ("response" in parsed) return parsed.response;
  const limited = limitRoute(request, "listening");
  if (limited) return limited;
  const synced = await sync(parsed.data);
  if ("response" in synced) return synced.response;
  const { signals } = synced;
  return withDigDb(async (db) => {
    // Only `listening` is written (`patchLearned`), so a reaction or thaw landing meanwhile keeps its scores.
    const taste = await getTaste(db, clientId);
    await patchLearned(db, clientId, { set: { listening: applyListening(taste.learned, parsed.data.source, signals).listening } });
    const profile = await getTaste(db, clientId);
    return NextResponse.json({ ...tasteBody(profile), toast: TOASTS.listeningSaved(signals.label, signals.artists.length) });
  });
}

const sourceSchema = z.enum(LISTENING_SOURCES);

/** `?source=spotify|lastfm`: removes that source's listening signals. */
export async function DELETE(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return NextResponse.json({ error: "Missing client_id" }, { status: 400 });
  const source = sourceSchema.safeParse(request.nextUrl.searchParams.get("source"));
  if (!source.success) return NextResponse.json({ error: "source must be spotify or lastfm" }, { status: 400 });
  return withDigDb(async (db) => {
    const taste = await getTaste(db, clientId);
    const removed = taste.learned.listening[source.data];
    if (removed) await patchLearned(db, clientId, { set: { listening: applyListening(taste.learned, source.data, null).listening } });
    const profile = removed ? await getTaste(db, clientId) : taste;
    return NextResponse.json({ ...tasteBody(profile), toast: removed ? TOASTS.listeningRemoved(removed.label) : null });
  });
}
