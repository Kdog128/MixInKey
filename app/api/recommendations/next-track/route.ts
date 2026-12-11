// -- CREATE TABLE next_track_cache (cache_key text PRIMARY KEY, result jsonb NOT NULL, created_at timestamptz DEFAULT now());

import { after, NextRequest, NextResponse } from "next/server";
import { parseMusicalKeyString } from "@/lib/camelot";
import { isMockMode } from "@/lib/recs/mock/providers";
import { getRecommendations } from "@/lib/recs/engine";
import { hasSignals, loadPersonalSignals, noSignals, type PersonalReaction, type PersonalSignals } from "@/lib/recs/personal";
import type { NextTrackOutcome, NextTrackSeed, PairedTrack } from "@/lib/recs/next-track";
import { getProviders } from "@/lib/recs/providers";
import { getUserAccessToken } from "@/lib/spotify-session";
import { createSupabaseServerClient } from "@/lib/supabase";
import { readVisitor } from "@/lib/account/visitor";

export const maxDuration = 60;

interface NextTrackCacheRow {
  cache_key: string;
  result: Partial<NextTrackOutcome>;
  created_at: string;
}

const NEXT_TRACK_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function isCacheFresh(createdAt: string): boolean {
  const createdMs = Date.parse(createdAt);
  if (!Number.isFinite(createdMs)) return false;
  return Date.now() - createdMs < NEXT_TRACK_CACHE_TTL_MS;
}

async function getFreshNextTrackCache(cacheKey: string): Promise<Partial<NextTrackOutcome> | null> {
  const supabase = createSupabaseServerClient();
  if (!supabase) return null;

  try {
    const { data, error } = await supabase
      .from("next_track_cache")
      .select("cache_key, result, created_at")
      .eq("cache_key", cacheKey)
      .maybeSingle();

    if (error) {
      console.warn("[next-track] Cache read failed:", { cacheKey, message: error.message });
      return null;
    }

    if (!data) return null;

    const row = data as NextTrackCacheRow;
    if (!isCacheFresh(row.created_at)) {
      console.log("[next-track] Cache stale:", cacheKey);
      return null;
    }

    const result = row.result;
    if (!result || !Array.isArray(result.tracks) || result.tracks.length === 0) {
      return null;
    }

    console.log("[next-track] Cache hit:", cacheKey);
    return result;
  } catch (err) {
    console.warn("[next-track] Cache read error:", err);
    return null;
  }
}

async function saveNextTrackCache(cacheKey: string, result: NextTrackOutcome): Promise<void> {
  const supabase = createSupabaseServerClient();
  if (!supabase) return;

  try {
    const { error } = await supabase.from("next_track_cache").upsert(
      {
        cache_key: cacheKey,
        result,
        created_at: new Date().toISOString(),
      },
      { onConflict: "cache_key" }
    );

    if (error) {
      console.warn("[next-track] Cache save failed:", { cacheKey, message: error.message });
      return;
    }

    console.log("[next-track] Cache saved:", cacheKey);
  } catch (err) {
    console.warn("[next-track] Cache save error:", err);
  }
}

const optionalText = (value: unknown) => (typeof value === "string" ? value.trim() : undefined);

function parseSeed(raw: unknown): NextTrackSeed | null {
  if (!raw || typeof raw !== "object") return null;
  const track = raw as Record<string, unknown>;
  const spotifyId = optionalText(track.spotify_id) ?? "";
  const camelot = optionalText(track.camelot) ?? "";
  const bpm = typeof track.bpm === "number" && Number.isFinite(track.bpm) ? track.bpm : null;

  if (!spotifyId || !camelot || bpm == null) {
    console.warn("[next-track] Invalid track2 input");
    return null;
  }

  return {
    spotify_id: spotifyId,
    camelot,
    bpm,
    name: optionalText(track.name),
    artist: optionalText(track.artist),
    album: optionalText(track.album) || undefined,
    release_date: optionalText(track.release_date) || undefined,
  };
}

/** The Set Planner's whole set so far: ids, plus names so other releases of those songs stay out too. */
function parseSetSoFar(raw: unknown): Array<{ spotify_id: string; name?: string; artist?: string }> {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const track = item as Record<string, unknown>;
    const spotifyId = optionalText(track.spotify_id);
    return spotifyId ? [{ spotify_id: spotifyId, name: optionalText(track.name), artist: optionalText(track.artist) }] : [];
  });
}

function parsePaired(raw: unknown): PairedTrack | null {
  if (!raw || typeof raw !== "object") return null;
  const track = raw as Record<string, unknown>;
  const spotifyId = optionalText(track.spotify_id);
  if (!spotifyId) return null;
  return {
    spotify_id: spotifyId,
    name: optionalText(track.name),
    artist: optionalText(track.artist),
    album: optionalText(track.album) || null,
  };
}

function parseExcludeIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [
    ...new Set(
      raw
        .filter((id): id is string => typeof id === "string")
        .map((id) => id.trim())
        .filter(Boolean)
    ),
  ];
}

/** Browser reactions read per request. */
const MAX_LOCAL_REACTIONS = 300;

const isRecord = (raw: unknown): raw is Record<string, unknown> => Boolean(raw) && typeof raw === "object" && !Array.isArray(raw);

/**
 * The browser's 🔥/🧊 (`lib/set-feedback.ts`, Spotify id → reaction) and when
 * it made them (`reacted_at`, where it knows): the newest
 * `MAX_LOCAL_REACTIONS`, by that time, then by order (the store adds the
 * newest last), so a fresh 🧊 is never the one left out.
 */
function parseReactions(raw: unknown, rawAt: unknown): { reactions: Record<string, PersonalReaction>; reactedAt: Record<string, string> } {
  if (!isRecord(raw)) return { reactions: {}, reactedAt: {} };
  const times = isRecord(rawAt) ? rawAt : {};
  const newest = Object.entries(raw)
    .filter((entry): entry is [string, PersonalReaction] => entry[0].length <= 64 && (entry[1] === "fire" || entry[1] === "ice"))
    .map(([id, reaction], order) => {
      const at = times[id];
      const when = typeof at === "string" && at.length <= 40 ? Date.parse(at) : NaN;
      return { id, reaction, order, at: Number.isFinite(when) ? (at as string) : null, when: Number.isFinite(when) ? when : -Infinity };
    })
    .sort((a, b) => b.when - a.when || b.order - a.order)
    .slice(0, MAX_LOCAL_REACTIONS);
  return {
    reactions: Object.fromEntries(newest.map((r) => [r.id, r.reaction])),
    reactedAt: Object.fromEntries(newest.flatMap((r) => (r.at ? [[r.id, r.at]] : []))),
  };
}

/**
 * The visitor's 🔥/🧊 and learned taste; only the browser's record without a
 * client id or database, or for an account's id this request isn't signed in
 * to (`readVisitor`: the picks still come, without the account's taste).
 */
async function personalSignals(request: NextRequest, local: Record<string, PersonalReaction>, localAt: Record<string, string>): Promise<PersonalSignals> {
  const browserOnly = { ...noSignals(), ids: local, localAt };
  const { clientId } = await readVisitor(request);
  const db = clientId ? createSupabaseServerClient() : null;
  if (!clientId || !db) return browserOnly;
  return loadPersonalSignals(db, clientId, local, localAt).catch((err) => {
    console.warn("[next-track] Couldn't load reactions:", err instanceof Error ? err.message : err);
    return browserOnly;
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      track2?: unknown;
      exclude_spotify_ids?: unknown;
      set_so_far?: unknown;
      widen?: unknown;
      paired_with?: unknown;
      energy?: unknown;
      popularity?: unknown;
      reactions?: unknown;
      count?: unknown;
      reacted_at?: unknown;
    };
    const seed = parseSeed(body.track2);

    if (!seed) {
      return NextResponse.json({ error: "Invalid track2 payload" }, { status: 400 });
    }

    if (!parseMusicalKeyString(seed.camelot)) {
      return NextResponse.json({ error: "Invalid Camelot key" }, { status: 400 });
    }

    const excludeIds = parseExcludeIds(body.exclude_spotify_ids);
    // A few more than 3 when the card lifts owned tracks from the browser's library scan (lib/recs/library.ts).
    const count = typeof body.count === "number" && Number.isInteger(body.count) ? Math.min(10, Math.max(1, body.count)) : 3;
    const setSoFar = parseSetSoFar(body.set_so_far);
    const widen = body.widen === true;
    const { reactions, reactedAt } = parseReactions(body.reactions, body.reacted_at);
    const [userToken, personal] = await Promise.all([
      getUserAccessToken().catch(() => null),
      personalSignals(request, reactions, reactedAt),
    ]);
    // A signed-in DJ's own playlists and anyone's 🔥/🧊 make results personal: don't serve or store them via the shared cache.
    const cacheable =
      !isMockMode() && !widen && excludeIds.length === 0 && setSoFar.length === 0 && !userToken && !hasSignals(personal) && count === 3;
    const pairedWith = parsePaired(body.paired_with);
    const energy = body.energy === "up" || body.energy === "down" || body.energy === "steady" ? body.energy : undefined;
    const popularity =
      typeof body.popularity === "number" && Number.isFinite(body.popularity)
        ? Math.min(100, Math.max(0, body.popularity))
        : undefined;
    const cacheKey = `next:v5:${seed.spotify_id}:${pairedWith?.spotify_id ?? ""}:${energy ?? ""}:${popularity ?? ""}`;

    if (cacheable && request.nextUrl.searchParams.get("bust") !== "1") {
      const cached = await getFreshNextTrackCache(cacheKey);
      if (cached) return NextResponse.json(cached);
    }

    const result = await getRecommendations(
      {
        mode: "next",
        seeds: [seed],
        count,
        context: { pairedWith, exclude: excludeIds, setSoFar, widen, userToken, energy, popularity, personal },
      },
      // DJ-set and Beatport research runs after the response; results show up next time.
      { providers: getProviders(), defer: (task) => after(task) }
    );
    const outcome: NextTrackOutcome = {
      tracks: result.tracks,
      sources_used: result.sourcesUsed,
      empty: result.empty,
      seed: result.seed ?? { mix_segment: false, mashup: false, low_confidence: false, originals: [] },
      notes: result.notes,
    };
    console.log("[next-track] Outcome:", {
      seed: seed.spotify_id,
      picks: outcome.tracks.length,
      sources: outcome.sources_used,
      empty: outcome.empty?.code ?? null,
      lowConfidenceSeed: outcome.seed.low_confidence,
    });

    if (cacheable && outcome.tracks.length > 0) await saveNextTrackCache(cacheKey, outcome);
    return NextResponse.json(outcome);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Internal error";
    console.error("[next-track] Unhandled error:", err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
