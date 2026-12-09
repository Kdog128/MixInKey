import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isUuid, notFound, withDigDb } from "@/lib/dig/http";
import { reorderPool } from "@/lib/dig/pool";
import { POOL_SORTS } from "@/lib/dig/sort";
import { parseJsonBody } from "@/lib/gigs/http";
import { readVisitor } from "@/lib/account/visitor";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const bodySchema = z.union([
  z.object({ ids: z.array(z.uuid()).max(200) }).strict(),
  z.object({ sort: z.enum(POOL_SORTS.map((s) => s.id) as [string, ...string[]]) }).strict(),
]);

/**
 * Saves the pool order: `{ ids }` (every pool row id, after a drag) or
 * `{ sort: "current" | "bpm" | "energy" | "camelot" }`. Anything but
 * "current" marks the pool as in set order. Answers `{ dig, toast: null }`.
 */
export async function POST(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId || !isUuid(id)) return notFound();
  const parsed = await parseJsonBody(request, bodySchema);
  if ("response" in parsed) return parsed.response;
  const order = parsed.data as { ids: string[] } | { sort: (typeof POOL_SORTS)[number]["id"] };
  return withDigDb(async (db) => NextResponse.json(await reorderPool(db, clientId, id, order)));
}
