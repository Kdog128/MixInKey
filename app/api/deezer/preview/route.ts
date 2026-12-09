import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { fetchDeezerPreviewAudio, findDeezerPreview } from "@/lib/deezer";
import { providerFetch } from "@/lib/http/backoff";
import { SPOTIFY_ID, parseJson } from "@/lib/http/zod-route";
import { limitRoute } from "@/lib/rate-limit";
import { getSpotifyToken } from "@/lib/spotify-auth";

/**
 * `POST /api/deezer/preview` `{ title?, artist?, isrc?, duration_ms?, spotify_id? }`
 * → the matching Deezer 30-second preview as audio (players, waveforms,
 * Essentia). Needs a title or an ISRC; checked with Zod (400 `{ error }`).
 * Rate limited per IP (`preview` in `lib/rate-limit.ts`): 429 with
 * `Retry-After`. 404 when Deezer has no preview.
 */
const text = (max: number) => z.string().trim().max(max).nullish();
const bodySchema = z.object({
  title: text(500),
  artist: text(500),
  isrc: text(32),
  duration_ms: z.number().finite().nonnegative().nullish(),
  spotify_id: z.union([z.literal(""), SPOTIFY_ID]).nullish(),
});

async function resolveIsrcFromSpotify(spotifyId: string): Promise<string | null> {
  try {
    const token = await getSpotifyToken();
    const res = await providerFetch(
      "spotify",
      `https://api.spotify.com/v1/tracks/${encodeURIComponent(spotifyId)}`,
      { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" },
      { timeoutMs: 2500, attempts: 1 }
    );
    if (!res.ok) {
      console.log("[deezer] Spotify ISRC lookup failed:", {
        spotifyId,
        status: res.status,
      });
      return null;
    }
    const track = (await res.json()) as { external_ids?: { isrc?: string | null } };
    return track.external_ids?.isrc?.trim() || null;
  } catch (err) {
    console.log("[deezer] Spotify ISRC lookup error:", {
      spotifyId,
      err: err instanceof Error ? err.message : err,
    });
    return null;
  }
}

export async function POST(request: NextRequest) {
  const parsed = await parseJson(request, bodySchema);
  if ("response" in parsed) return parsed.response;
  const body = parsed.data;
  if (!body.title && !body.isrc) {
    return NextResponse.json({ error: "Missing title or ISRC" }, { status: 400 });
  }
  const limited = limitRoute(request, "preview");
  if (limited) return limited;

  try {
    const title = body.title?.trim() ?? "";
    const artist = body.artist?.trim() ?? "";
    const spotifyId = body.spotify_id?.trim() || null;
    let isrc = body.isrc?.trim() || null;

    if (!isrc && spotifyId) {
      isrc = await resolveIsrcFromSpotify(spotifyId);
    }

    console.log("[deezer] Preview request:", {
      title,
      artist,
      isrc,
      isrcSource: body.isrc?.trim() ? "client" : isrc ? "spotify_track" : null,
      spotifyId,
      duration_ms: body.duration_ms ?? null,
    });

    const match = await findDeezerPreview({
      title,
      artist,
      isrc,
      duration_ms: body.duration_ms ?? undefined,
    });

    if (!match?.preview) {
      return NextResponse.json({ error: "No Deezer preview" }, { status: 404 });
    }

    const audio = await fetchDeezerPreviewAudio(match.preview);
    if (!audio || audio.byteLength === 0) {
      console.log("[deezer] Match rejected:", {
        reason: "preview_download_failed",
        title: match.title,
      });
      return NextResponse.json({ error: "Preview download failed" }, { status: 404 });
    }

    console.log("[deezer] Preview audio:", {
      spotifyId,
      deezerId: match.id,
      title: match.title,
      artist: match.artist?.name ?? null,
      byteLength: audio.byteLength,
    });

    return new NextResponse(new Uint8Array(audio), {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
        "X-Deezer-Preview-Url": match.preview,
        "X-Deezer-Title": encodeURIComponent(match.title),
        "X-Deezer-Artist": encodeURIComponent(match.artist?.name ?? ""),
        "X-Deezer-Id": String(match.id),
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
