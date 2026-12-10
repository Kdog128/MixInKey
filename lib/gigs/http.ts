/**
 * Shared plumbing for the gig API routes (`app/api/gigs/**`) and the perform
 * log's (`app/api/perform/**`, whose store throws the same `GigStoreError`):
 * the database client, JSON body validation with Zod, and mapping store
 * errors to HTTP.
 *
 * Responses: `{ error }` with 400 (invalid input), 404, 503 + `code:
 * "needs_migration" | "unconfigured"` (the database can't serve gigs yet) or
 * 500. Key exports: `withGigsDb`, `parseJsonBody`, `isGigId`.
 */
import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { GigStoreError } from "@/lib/gigs/store";
import { createSupabaseServerClient } from "@/lib/supabase";

const STATUS = { needs_migration: 503, not_found: 404, db: 500 } as const;

export async function withGigsDb(handler: (db: SupabaseClient) => Promise<Response>): Promise<Response> {
  const db = createSupabaseServerClient();
  if (!db) {
    return NextResponse.json({ error: "Supabase is not configured", code: "unconfigured" }, { status: 503 });
  }
  try {
    return await handler(db);
  } catch (err) {
    if (err instanceof GigStoreError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: STATUS[err.code] });
    }
    console.error("[gigs] Unexpected error:", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}

/** The request's JSON body parsed with `schema`, or a 400 response naming the first problem. */
export async function parseJsonBody<T extends z.ZodType>(
  request: Request,
  schema: T
): Promise<{ data: z.infer<T> } | { response: Response }> {
  const body = await request.json().catch(() => undefined);
  const result = schema.safeParse(body);
  if (result.success) return { data: result.data };
  const issue = result.error.issues[0];
  const where = issue?.path.length ? `${issue.path.join(".")}: ` : "";
  return { response: NextResponse.json({ error: `${where}${issue?.message ?? "Invalid request"}` }, { status: 400 }) };
}

const gigId = z.uuid();

/** Route ids are uuids; anything else can't be a gig (and would make Postgres error). */
export function isGigId(id: string | undefined): id is string {
  return gigId.safeParse(id).success;
}
