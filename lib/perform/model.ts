/**
 * The perform log's shapes, shared by Perform mode (browser) and the perform
 * API (`app/api/perform/**`): the event vocabulary, the track snapshot every
 * event and session plan carries, the Zod schemas for the routes, and the
 * adapter from the phases 10–18 track's controller events (`PerformEvent`
 * from `lib/midi/sync.ts`) onto the log.
 *
 * Event vocabulary (`perform_events.type`):
 * - Set-level steps from Perform mode (`lib/perform/state.ts`), source
 *   `manual` (buttons, keys) or `controller` (the controller's live-deck
 *   inference moved now playing): `session_started`, `track_started` (a
 *   track became now playing — the played sequence is these events in
 *   order), `back` (undo of an advance), `skipped`, `swapped`, `off_plan`,
 *   `session_ended`.
 * - Deck-level controller events, logged as Live sync reports them (source
 *   `controller`, with deck and confidence): `track_loaded`, `deck_started`
 *   (Phase 10's `track_started`: a deck's track was first heard, which is
 *   usually the start of a blend — renamed so it can't be mistaken for the
 *   set-level `track_started`), `transition_started`, `transition_ended`,
 *   `track_stopped`. Phase 10's `now_playing_changed` isn't logged as is: it
 *   drives the set state, which logs `track_started` with the same deck and
 *   confidence.
 * - Guests (Phase 5c): `request_accepted` (the DJ took a guest request; it
 *   went into the set at `position`, payload `{ request_id, score, guest }`),
 *   `crowd_reaction` (taps on the request page during the playing track,
 *   source `crowd`, written by the server; payload `{ counts: { fire, ice,
 *   hands } }` — a row holds one guest's batch, so per-track totals are the
 *   sum of `counts` over the rows for that `position`/`spotify_id`).
 * - Chill mode (`mode: "chill"`) logs `track_started` with source `auto`
 *   when a preview ends and the queue moves on, and `queued` when a rolling
 *   recommendation joins the end of the queue (payload `{ reason,
 *   off_plan: <bench | pool | recs> }`).
 *
 * Key exports: `PERFORM_EVENT_TYPES`, `PerformEventType`, `PerformLogEvent`,
 * `TrackSnapshot`, `snapshotTrack`, `controllerLogEvent`,
 * `createSessionSchema`, `updateSessionSchema`, `appendEventsSchema`,
 * `PerformSession`, `PerformSessionSummary`, `StoredPerformEvent`,
 * `SESSION_COLUMNS`, `EVENT_COLUMNS`, `MAX_EVENTS_PER_REQUEST`, `isUuid`.
 */
import { z } from "zod";
import type { PerformEvent } from "@/lib/midi/sync";

export const PERFORM_EVENT_TYPES = [
  "session_started",
  "track_started",
  "back",
  "skipped",
  "swapped",
  "off_plan",
  "session_ended",
  "track_loaded",
  "deck_started",
  "transition_started",
  "transition_ended",
  "track_stopped",
  "request_accepted",
  "crowd_reaction",
  "queued",
] as const;

export type PerformEventType = (typeof PERFORM_EVENT_TYPES)[number];

export const PERFORM_SOURCES = ["manual", "controller", "auto", "crowd"] as const;

export type PerformSource = (typeof PERFORM_SOURCES)[number];

/** What an event or a session plan remembers about a track. */
export interface TrackSnapshot {
  spotify_id: string;
  name: string;
  artist: string;
  image: string | null;
  bpm: number | null;
  camelot_label: string | null;
  duration_ms: number | null;
}

/** One perform-log entry as the browser builds it; `id` is made in the browser so a retried upload can't double it. */
export interface PerformLogEvent {
  id: string;
  type: PerformEventType;
  /** Epoch ms. */
  at: number;
  /** Position in the running order at the time (0-based). */
  position: number | null;
  /** The position it moved from or replaced. */
  from_position: number | null;
  deck: number | null;
  source: PerformSource;
  confidence: number | null;
  spotify_id: string | null;
  track: TrackSnapshot | null;
  payload: Record<string, unknown>;
}

export function snapshotTrack(track: {
  spotify_id: string;
  name: string;
  artist: string;
  image: string | null;
  bpm: number | null;
  camelot_label: string | null;
  duration_ms?: number | null;
}): TrackSnapshot {
  return {
    spotify_id: track.spotify_id,
    name: track.name,
    artist: track.artist,
    image: track.image,
    bpm: track.bpm,
    camelot_label: track.camelot_label,
    duration_ms: track.duration_ms || null,
  };
}

const CONTROLLER_TYPES: Partial<Record<PerformEvent["type"], PerformEventType>> = {
  track_loaded: "track_loaded",
  track_started: "deck_started",
  transition_started: "transition_started",
  transition_ended: "transition_ended",
  track_stopped: "track_stopped",
};

/**
 * A Live sync event as a log entry, or null for the ones the set state logs
 * itself (`now_playing_changed`) and for manual ones (Back/Next in the Live
 * sync panel reach the set state the same way).
 */
export function controllerLogEvent(
  event: PerformEvent,
  { id, track }: { id: string; track: (position: number) => TrackSnapshot | null }
): PerformLogEvent | null {
  const type = CONTROLLER_TYPES[event.type];
  if (!type || event.source !== "controller") return null;
  const snapshot = event.position != null ? track(event.position) : null;
  return {
    id,
    type,
    at: event.at,
    position: event.position,
    from_position: event.from,
    deck: event.deck,
    source: "controller",
    confidence: event.confidence,
    spotify_id: snapshot?.spotify_id || null,
    track: snapshot,
    payload: {},
  };
}

// ─── API shapes ──────────────────────────────────────────────────────────────

export const MAX_EVENTS_PER_REQUEST = 100;

const uuid = z.uuid();

/** Session ids (and gig ids in queries) are uuids; anything else can't exist (and would make Postgres error). */
export const isUuid = (id: string | null | undefined): id is string => uuid.safeParse(id).success;
const MAX_PLAN_TRACKS = 300;
const MAX_JSON_CHARS = 4000;

const text = (max: number) => z.string().trim().max(max);

export const trackSnapshotSchema = z.object({
  spotify_id: text(120),
  name: text(300),
  artist: text(300),
  image: z.string().max(2000).nullable().default(null),
  bpm: z.number().gt(0).lt(400).nullable().default(null),
  camelot_label: z.string().max(4).nullable().default(null),
  duration_ms: z.number().int().min(0).max(4 * 60 * 60_000).nullable().default(null),
});

const smallJson = z
  .record(z.string().max(60), z.unknown())
  .refine((value) => JSON.stringify(value).length <= MAX_JSON_CHARS, `Keep it under ${MAX_JSON_CHARS} characters`);

const position = z.number().int().min(0).max(999).nullable().default(null);

export const performEventSchema = z.object({
  id: z.uuid(),
  type: z.enum(PERFORM_EVENT_TYPES),
  at: z.iso.datetime({ offset: true }),
  position,
  from_position: position,
  deck: z.number().int().min(1).max(4).nullable().default(null),
  source: z.enum(PERFORM_SOURCES).default("manual"),
  confidence: z.number().min(0).max(1).nullable().default(null),
  spotify_id: z.string().max(120).nullable().default(null),
  track: trackSnapshotSchema.nullable().default(null),
  payload: smallJson.default({}),
});

export const createSessionSchema = z
  .object({
    id: z.uuid(),
    gig_id: z.uuid().nullable().default(null),
    setlist_id: z.uuid().nullable().default(null),
    mode: z.enum(["perform", "chill"]).default("perform"),
    plan: z.array(trackSnapshotSchema).max(MAX_PLAN_TRACKS).default([]),
    settings: smallJson.default({}),
    started_at: z.iso.datetime({ offset: true }),
  })
  .strict();

export const updateSessionSchema = z
  .object({
    status: z.enum(["live", "paused", "ended"]),
    ended_at: z.iso.datetime({ offset: true }).nullable().optional(),
  })
  .strict();

export const appendEventsSchema = z
  .object({ events: z.array(performEventSchema).min(1).max(MAX_EVENTS_PER_REQUEST) })
  .strict();

export type CreateSessionInput = z.infer<typeof createSessionSchema>;
export type UpdateSessionInput = z.infer<typeof updateSessionSchema>;
export type PerformEventInput = z.infer<typeof performEventSchema>;

/** Columns read from `perform_sessions` (never `client_id`). */
export const SESSION_COLUMNS = "id, gig_id, setlist_id, mode, status, plan, settings, started_at, ended_at, created_at, updated_at";

/** Columns read from `perform_events` (never `client_id`). */
export const EVENT_COLUMNS = "id, session_id, type, at, position, from_position, deck, source, confidence, spotify_id, track, payload";

export interface PerformSession {
  id: string;
  gig_id: string | null;
  setlist_id: string | null;
  mode: "perform" | "chill";
  status: "live" | "paused" | "ended";
  plan: TrackSnapshot[];
  settings: Record<string, unknown>;
  started_at: string;
  ended_at: string | null;
  created_at: string;
  updated_at: string;
}

/** A session in a list: no plan, but how long it is and how much was logged. */
export type PerformSessionSummary = Omit<PerformSession, "plan" | "settings"> & { plan_length: number; event_count: number };

/** A logged event as the API returns it (`at` as an ISO string). */
export type StoredPerformEvent = Omit<PerformLogEvent, "at"> & { session_id: string; at: string };
