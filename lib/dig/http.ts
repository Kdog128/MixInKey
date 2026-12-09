/**
 * Route plumbing for the Dig API (`app/api/dig/**`, `app/api/taste/**` and
 * the Dig routes under `app/api/gigs/[id]/`): the database client, error →
 * HTTP mapping, and advancing a research run after the response.
 *
 * Errors answer `{ error, code, paused }` (plus `toast` where the UI shows
 * one) with the status in `DIG_ERRORS`; a missing Dig table, column or
 * function is 503 `needs_migration`; no database is 503 `unconfigured`.
 *
 * Key exports: `withDigDb`, `advanceRun`, `kickIfStalled`, `digForGigPage`,
 * `isUuid`, `notFound`, `DIG_ROUTE_MAX_DURATION`.
 */
import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { digError, type Toast } from "@/lib/dig/copy";
import { isStalled, stepRun } from "@/lib/dig/research";
import { requestNextStep, runInBackground } from "@/lib/dig/schedule";
import { DIG_ERRORS } from "@/lib/dig/copy";
import type { DigView } from "@/lib/dig/model";
import { DigError, loadDigView, type Db } from "@/lib/dig/store";
import { GigStoreError } from "@/lib/gigs/store";
import { createSupabaseServerClient } from "@/lib/supabase";
import { z } from "zod";

const uuid = z.uuid();

/** Gig, run and track ids are uuids; anything else is a 404 (and would make Postgres error). */
export const isUuid = (id: string | undefined): id is string => uuid.safeParse(id).success;

export const notFound = (what = "Gig") => NextResponse.json({ error: `${what} not found`, code: "not_found" }, { status: 404 });

/** Seconds a Dig route may run (its `after()` work included); works on every Vercel plan. */
export const DIG_ROUTE_MAX_DURATION = 60;

export async function withDigDb(
  handler: (db: SupabaseClient & Db) => Promise<Response>,
  errorToast?: (message: string) => Toast
): Promise<Response> {
  const db = createSupabaseServerClient();
  if (!db) return NextResponse.json({ error: "Supabase is not configured", code: "unconfigured" }, { status: 503 });
  try {
    return await handler(db);
  } catch (err) {
    if (err instanceof DigError || err instanceof GigStoreError) {
      const code = err.code === "db" ? "internal" : err.code;
      const { body, status } = digError(code, err.message);
      return NextResponse.json({ ...body, ...(errorToast && { toast: errorToast(body.error) }) }, { status });
    }
    console.error("[dig] Unexpected error:", err);
    return NextResponse.json({ error: "Internal error", ...(errorToast && { toast: errorToast("Something went wrong. Try again.") }) }, { status: 500 });
  }
}

const workerId = () => `${process.env.VERCEL_REGION ?? "local"}-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;

/** One worker step; if the run isn't finished, asks for the next one. */
export async function advanceRun(db: Db, origin: string, clientId: string, runId: string): Promise<void> {
  const state = await stepRun(db, clientId, runId, workerId());
  if (state === "continue") await requestNextStep(origin, runId, clientId);
}

/** Polling keeps a run alive: if nobody holds its lease, step it after the response. */
export function kickIfStalled(db: Db, origin: string, clientId: string, run: { id: string; status: string; lease_expires_at?: unknown } | null): void {
  if (run && isStalled(run)) runInBackground(() => advanceRun(db, origin, clientId, run.id));
}

/**
 * The `dig` part of `GET /api/gigs/[id]`, never failing the gig itself:
 * `{ dig }`, or `{ dig: null, dig_error: { code, error } }` when Dig can't
 * load (e.g. its migration isn't applied). Resumes stalled runs.
 */
export async function digForGigPage(
  db: Db,
  origin: string,
  clientId: string,
  gigId: string
): Promise<{ dig: DigView } | { dig: null; dig_error: { code: string; error: string } }> {
  try {
    const dig = await loadDigView(db, clientId, gigId);
    kickIfStalled(db, origin, clientId, dig.run);
    kickIfStalled(db, origin, clientId, dig.refill);
    return { dig };
  } catch (err) {
    if (err instanceof DigError && err.code === "needs_migration") {
      return { dig: null, dig_error: { code: err.code, error: DIG_ERRORS.needs_migration.message } };
    }
    console.error("[dig] Couldn't load the gig's pool:", err);
    return { dig: null, dig_error: { code: "internal", error: "The pool couldn't load. Reload to try again." } };
  }
}
