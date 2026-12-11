/**
 * Shared plumbing for the gig API routes (`app/api/gigs/**`) and the perform
 * log's (`app/api/perform/**`, whose store throws the same `GigStoreError`):
 * the database client, input validation with Zod, and mapping store errors
 * to HTTP. The validation helpers (`parseJsonBody`, `parseQuery`) are what
 * every API route uses for its JSON body and query string.
 *
 * Responses: `{ error }` with 400 (invalid input, naming the first problem),
 * 404, 503 + `code: "needs_migration" | "unconfigured"` (the database can't
 * serve gigs yet) or 500. Key exports: `withGigsDb`, `parseJsonBody`,
 * `parseQuery`, `isGigId`.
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

type Parsed<T extends z.ZodType> = { data: z.infer<T> } | { response: Response };

function parsed<T extends z.ZodType>(result: z.ZodSafeParseResult<z.infer<T>>): Parsed<T> {
  if (result.success) return { data: result.data };
  const issue = result.error.issues[0];
  const where = issue?.path.length ? `${issue.path.join(".")}: ` : "";
  return { response: NextResponse.json({ error: `${where}${issue?.message ?? "Invalid request"}` }, { status: 400 }) };
}

/** The request's JSON body parsed with `schema`, or a 400 response naming the first problem. */
export async function parseJsonBody<T extends z.ZodType>(request: Request, schema: T): Promise<Parsed<T>> {
  return parsed<T>(schema.safeParse(await request.json().catch(() => undefined)));
}

/**
 * The request's query string (each name's last value) parsed with `schema`,
 * or a 400 response naming the first problem. Use a non-strict object: the
 * legacy `client_id` parameter may ride along.
 */
export function parseQuery<T extends z.ZodType>(request: { nextUrl: URL }, schema: T): Parsed<T> {
  return parsed<T>(schema.safeParse(Object.fromEntries(request.nextUrl.searchParams)));
}

const gigId = z.uuid();

/** Route ids are uuids; anything else can't be a gig (and would make Postgres error). */
export function isGigId(id: string | undefined): id is string {
  return gigId.safeParse(id).success;
}
