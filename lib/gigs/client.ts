/**
 * Browser calls to the gig API, scoped to the visitor (`visitorFetch`).
 * Failures throw `GigsApiError`; `isGigsUnavailable(err)` is true when the
 * database can't serve gigs yet (migration not applied, or no database), so
 * pages show a "needs the database update" state instead of an error.
 *
 * Used by `/gigs`, `/gigs/[id]` and `/perform`, and by `lib/gig-feed/client.ts`.
 * Key exports: `fetchGigs`, `fetchGig`, `createGig`, `updateGig`, `deleteGig`,
 * `callGigsApi`, `GigsApiError`, `isGigsUnavailable`.
 */
import type { CreateGigInput, Gig, UpdateGigInput } from "@/lib/gigs/model";
import { visitorFetch } from "@/lib/visitor-id";

export class GigsApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string
  ) {
    super(message);
  }
}

export function isGigsUnavailable(err: unknown): err is GigsApiError {
  return err instanceof GigsApiError && err.status === 503;
}

/** One gig API call with the visitor header; throws `GigsApiError` on failure. */
export async function callGigsApi<T>(path: string, init?: { method: string; body?: unknown }): Promise<T> {
  const res = await visitorFetch(path, {
    method: init?.method ?? "GET",
    ...(init?.body !== undefined && {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(init.body),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!res.ok) throw new GigsApiError(data.error ?? `Request failed (${res.status})`, res.status, data.code);
  return data;
}

const gigPath = (id: string) => `/api/gigs/${encodeURIComponent(id)}`;

export const fetchGigs = () => callGigsApi<{ gigs: Gig[] }>("/api/gigs").then((data) => data.gigs);

export const fetchGig = (id: string) => callGigsApi<{ gig: Gig }>(gigPath(id)).then((data) => data.gig);

/** Creates a gig in the browser's time zone. */
export const createGig = (input: CreateGigInput) =>
  callGigsApi<{ gig: Gig }>("/api/gigs", {
    method: "POST",
    body: { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...input },
  }).then((data) => data.gig);

export const updateGig = (id: string, patch: UpdateGigInput) =>
  callGigsApi<{ gig: Gig }>(gigPath(id), { method: "PATCH", body: patch }).then((data) => data.gig);

export const deleteGig = (id: string) => callGigsApi<{ id: string; name: string }>(gigPath(id), { method: "DELETE" });
