/**
 * Browser calls to the Dig API (`docs/DIG_API.md`), scoped to the visitor
 * (`visitorFetch`). Every mutation answers the full `DigView`, which callers
 * swap in for their copy. Failures throw `DigApiError` carrying the route's
 * `code`, whether research is `paused`, and the ready `toast` when the route
 * sent one.
 *
 * Used by the Dig UI: the composer (`/gigs/new`), the gig page's Dig section
 * and the taste page (`/taste`). Key exports: `DigApiError`, `fetchDigStatus`,
 * `fetchGigDig`, `startResearch`, `reactToTrack`, `lockTrack`, `saveTrackReading`,
 * `promoteTrack`, `reorderPool`, `sortPool`, `importToPool`, `fetchTaste`, `saveTaste`,
 * `resetTaste`, `syncListening`, `removeListening`, `DigStatus`, `GigDigResponse`,
 * `TasteResponse`, `ListeningSync`.
 */
import type { Toast } from "@/lib/dig/copy";
import type { BenchTrack, DigView, PoolTrack, Reaction, ResearchRunView } from "@/lib/dig/model";
import type { ImportTrack } from "@/lib/dig/pool";
import type { PoolSort } from "@/lib/dig/sort";
import type { LastfmPeriod, ListeningSource, QuizAnswers, tasteBody } from "@/lib/dig/taste";
import type { Gig } from "@/lib/gigs/model";
import { visitorFetch } from "@/lib/visitor-id";

export class DigApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly paused = false,
    readonly toast?: Toast
  ) {
    super(message);
  }
}

async function call<T>(path: string, init?: { method: string; body?: unknown }): Promise<T> {
  const res = await visitorFetch(path, {
    method: init?.method ?? "GET",
    ...(init?.body !== undefined && {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(init.body),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string; paused?: boolean; toast?: Toast };
  if (!res.ok) throw new DigApiError(data.error ?? `Request failed (${res.status})`, res.status, data.code, data.paused === true, data.toast);
  return data;
}

const post = <T>(path: string, body?: unknown) => call<T>(path, { method: "POST", body });
const gigPath = (gigId: string) => `/api/gigs/${encodeURIComponent(gigId)}`;

export interface DigStatus {
  ai: boolean;
  paused: boolean;
  code: "no_key" | "cap_visitor" | "cap_global" | "needs_migration" | null;
  reason: string | null;
  remaining: { visitor: number; global: number };
  limits: { visitor: number; global: number } | null;
  resets_at: string | null;
  model: string;
}

export const fetchDigStatus = () => call<DigStatus>("/api/dig/status");

/** The gig page's poll: the gig plus its Dig state, or `dig: null` with the reason Dig can't load. */
export type GigDigResponse = { gig: Gig; dig: DigView } | { gig: Gig; dig: null; dig_error: { code: string; error: string } };

export const fetchGigDig = (gigId: string) => call<GigDigResponse>(gigPath(gigId));

export const startResearch = (gigId: string) =>
  post<{ run: ResearchRunView; cached: boolean; dig: DigView }>(`${gigPath(gigId)}/research`);

export interface DigMutation {
  dig: DigView;
  toast: Toast | null;
}

/** A BPM/key the DJ confirmed for a pool track (Prep: Essentia on their own file). */
export const saveTrackReading = (gigId: string, trackId: string, reading: { bpm: number; musical_key: string }) =>
  post<DigMutation>(`${gigPath(gigId)}/pool/${encodeURIComponent(trackId)}/reading`, reading);

export const reactToTrack = (gigId: string, trackId: string, reaction: Reaction | null) =>
  post<DigMutation & { replacement?: PoolTrack; refill_run_id?: string }>(
    `${gigPath(gigId)}/pool/${encodeURIComponent(trackId)}/react`,
    { reaction }
  );

export const lockTrack = (gigId: string, trackId: string, locked: boolean) =>
  post<DigMutation>(`${gigPath(gigId)}/pool/${encodeURIComponent(trackId)}/lock`, { locked });

/** "+ Pool" (no index: append) or a drop onto a pool row (that row's index). */
export const promoteTrack = (gigId: string, trackId: string, index?: number) =>
  post<DigMutation & { demoted?: BenchTrack }>(
    `${gigPath(gigId)}/bench/${encodeURIComponent(trackId)}/promote`,
    index == null ? {} : { index }
  );

export const reorderPool = (gigId: string, ids: string[]) => post<DigMutation>(`${gigPath(gigId)}/order`, { ids });

export const sortPool = (gigId: string, sort: PoolSort) => post<DigMutation>(`${gigPath(gigId)}/order`, { sort });

/** Imported tracks (Rekordbox) into the pool, overflow onto the bench. */
export const importToPool = (gigId: string, tracks: ImportTrack[], playlist: string) =>
  post<DigMutation & { added: number; benched: number; skipped: number }>(`${gigPath(gigId)}/pool/import`, { tracks, playlist });

/** The visitor's quiz answers and what reactions taught (`tasteBody` in `taste.ts`). */
export type TasteResponse = ReturnType<typeof tasteBody> & { toast?: Toast | null };

export const fetchTaste = () => call<TasteResponse>("/api/taste");

export const saveTaste = (answers: QuizAnswers) => call<TasteResponse>("/api/taste", { method: "PUT", body: { answers } });

export const resetTaste = () => post<TasteResponse>("/api/taste/reset");

/** What `POST /api/taste/listening` syncs: one listening source. */
export type ListeningSync = { source: "lastfm"; username: string; period: LastfmPeriod } | { source: "spotify"; period?: "short_term" | "medium_term" | "long_term" };

/** Fetches a source's top artists into the taste profile (replacing that source's last sync). */
export const syncListening = (body: ListeningSync) => post<TasteResponse>("/api/taste/listening", body);

/** Drops one source's listening signals. */
export const removeListening = (source: ListeningSource) => call<TasteResponse>(`/api/taste/listening?source=${source}`, { method: "DELETE" });
