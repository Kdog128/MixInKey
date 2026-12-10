import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isUuid, notFound, withDigDb } from "@/lib/dig/http";
import { importToPool } from "@/lib/dig/pool";
import { POOL_IMPORT_MAX } from "@/lib/dig/model";
import { parseJsonBody } from "@/lib/gigs/http";
import { readVisitor } from "@/lib/account/visitor";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const text = (max: number) => z.string().trim().max(max);
const trackSchema = z.object({
  spotify_id: text(120).nullable(),
  title: text(300).min(1),
  artist: text(300).min(1),
  album: text(300).default(""),
  mix: text(200).nullable().default(null),
  bpm: z.number().gt(0).lt(400).nullable().default(null),
  musical_key: text(20).nullable().default(null),
  camelot: z.string().regex(/^(1[0-2]|[1-9])[AB]$/).nullable().default(null),
  genres: z.array(text(60)).max(20).default([]),
  artwork_url: text(1000).nullable().default(null),
  preview_url: text(1000).nullable().default(null),
  duration_ms: z.number().int().min(0).nullable().default(null),
  popularity: z.number().int().min(0).max(100).nullable().default(null),
  release_date: text(10).nullable().default(null),
  isrc: text(20).nullable().default(null),
  sources: z
    .array(z.object({ kind: z.enum(["web", "provider"]), label: text(60), url: text(1000).optional(), bpm: z.number().nullable().optional(), camelot: z.string().max(4).nullable().optional() }))
    .max(10)
    .default([]),
});

const bodySchema = z.object({ tracks: z.array(trackSchema).min(1).max(POOL_IMPORT_MAX), playlist: text(200).min(1) }).strict();

/**
 * Imports tracks into the gig's pool (Phase 3, Rekordbox): up to 50 in the
 * pool, the rest onto the bench; tracks already there or without a Spotify id
 * are skipped. Answers `{ dig, toast: null, added, benched, skipped }`.
 */
export async function POST(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isUuid(id)) return notFound();
  const parsed = await parseJsonBody(request, bodySchema);
  if ("response" in parsed) return parsed.response;
  const { tracks, playlist } = parsed.data;
  return withDigDb(async (db) => NextResponse.json(await importToPool(db, clientId, id, tracks, `From your Rekordbox playlist “${playlist}”`)));
}
