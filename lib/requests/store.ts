/**
 * Guest requests, crowd reactions and the party playlist, server side.
 *
 * Owner paths (the DJ's client_id; the session or gig must be theirs):
 * - A session's request page: `requestLink` (the `requests` token, minted on
 *   first ask or rotated), `closeRequests`, `publishNowPlaying` (what guests
 *   see playing and which position their reactions belong to, kept on
 *   `perform_sessions.settings.requests_now`), `sessionQueue` (pending
 *   requests, oldest first, and the reaction totals for now playing),
 *   `decideRequest`.
 * - A gig's party playlist: `partyLink` (the `collab` token), `closeParty`,
 *   `partyQueue`, `moderateSuggestion` (approve → Phase 2's `importToPool`,
 *   which keeps the pool at 50 with the rest on the bench and skips tracks
 *   already there; reject).
 *
 * Guest paths (a live `requests` or `collab` token, nothing else):
 * `guestView` (what the page shows, including the guest's own requests and
 * their status), `submitGuest` (profanity filter, rate limits, dedupe, the
 * track's BPM/key from the cache or, within daily caps, MixInKey's pipeline, then a `guest_requests` row
 * under the DJ's client_id), `reactGuest` (a batch of 🔥/❄️/🙌 taps logged as
 * one `crowd_reaction` event at now playing's position).
 *
 * Rate limits, per action: in server memory (`RateLimiter`) per guest (a
 * salted hash of token + IP + the page's device id), per IP (looser: a venue
 * shares one) and per room (the token); plus a durable per-guest count on
 * `guest_requests`, which holds across server instances. Never a raw IP.
 *
 * Errors: `GigStoreError` (`needs_migration`, `not_found`, `db`) for the
 * database, `GuestError` (with an HTTP status, and `retryAfterMs` on 429)
 * for what a guest did. Used by `app/api/perform/sessions/[id]/requests/**`,
 * `app/api/gigs/[id]/party/**` and `app/api/guest/[token]/**`.
 */
import { createHash, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchTrackAudioAnalysis } from "@/lib/audio-analysis";
import { isMissingSchemaError, warnMissingSchemaOnce } from "@/lib/db-errors";
import { importToPool } from "@/lib/dig/pool";
import { int } from "@/lib/recs/ai/config";
import { hashKey, takeDailyRun } from "@/lib/recs/ai/usage";
import type { Db as DigDb } from "@/lib/dig/store";
import { GigStoreError } from "@/lib/gigs/store";
import { snapshotTrack } from "@/lib/perform/model";
import {
  EMPTY_COUNTS,
  REQUEST_COLUMNS,
  toGuestRequest,
  type GuestKind,
  type GuestRequest,
  type GuestSubmit,
  type GuestTrack,
  type GuestView,
  type NowPlaying,
  type ReactionCounts,
} from "@/lib/requests/model";
import { checkText, PROFANITY_MESSAGE } from "@/lib/requests/profanity";
import { RateLimiter, type RateDecision } from "@/lib/requests/rate-limit";
import { addCounts, countsFromPayload } from "@/lib/requests/reactions";
import { currentShareToken, liveShareToken, resolveShareToken, revokeShareTokens, type ResolvedShareToken } from "@/lib/share-tokens";
import { getCachedTrackAnalysis, isFreshNegativeCache } from "@/lib/tracks-cache";

type Db = Pick<SupabaseClient, "from">;
type DbError = { code?: string; message: string };

export const REQUESTS_NEEDS_MIGRATION_MESSAGE = "Guest requests need a database update that hasn't been applied to this site yet. Everything else in Perform mode works.";

export class GuestError extends Error {
  constructor(
    readonly status: 400 | 404 | 409 | 422 | 429,
    message: string,
    readonly retryAfterMs: number | null = null
  ) {
    super(message);
  }
}

function fail(error: DbError, context: string): never {
  if (isMissingSchemaError(error)) {
    warnMissingSchemaOnce("requests", error);
    throw new GigStoreError("needs_migration", REQUESTS_NEEDS_MIGRATION_MESSAGE);
  }
  console.error(`[requests] ${context} failed:`, error.message);
  throw new GigStoreError("db", error.message);
}

async function rows<T>(query: PromiseLike<{ data: T | null; error: DbError | null }>, context: string): Promise<T | null> {
  const { data, error } = await query;
  if (error) fail(error, context);
  return data;
}

// ─── Guests: who they are, and how often they may ask ───────────────────────

/** A guest as the limits see them: salted hashes, never the raw IP. */
export interface GuestIdentity {
  /** This device on this link (IP + the page's random device id). */
  key: string;
  /** Everyone behind this IP on this link (a venue shares one). */
  ip: string;
}

const salt = () => process.env.GUEST_FINGERPRINT_SALT || "mixinkey-guests";
const hash = (...parts: string[]) => createHash("sha256").update([salt(), ...parts].join("\u0000")).digest("base64url").slice(0, 24);

export function guestIdentity(token: string, ip: string, device: string | null): GuestIdentity {
  return { key: hash(token, ip, device ?? ""), ip: hash(token, ip) };
}

const MINUTE = 60_000;
/** Requests: one every 15 s and four per 10 minutes per guest; a shared IP 30 per 10 minutes; a room 60 a minute. */
const REQUEST_LIMITS = {
  guest: new RateLimiter([
    { limit: 1, windowMs: 15_000 },
    { limit: 4, windowMs: 10 * MINUTE },
  ]),
  ip: new RateLimiter([{ limit: 30, windowMs: 10 * MINUTE }]),
  room: new RateLimiter([{ limit: 60, windowMs: MINUTE }]),
};
/** Durable per-guest cap on `guest_requests` (holds across server instances). */
const DURABLE_REQUESTS = { limit: 4, windowMs: 10 * MINUTE };
/** Party suggestions: one every 5 s and 15 an hour per guest. */
const COLLAB_LIMITS = {
  guest: new RateLimiter([
    { limit: 1, windowMs: 5000 },
    { limit: 15, windowMs: 60 * MINUTE },
  ]),
  ip: new RateLimiter([{ limit: 60, windowMs: 60 * MINUTE }]),
  room: new RateLimiter([{ limit: 60, windowMs: MINUTE }]),
};
const DURABLE_COLLAB = { limit: 15, windowMs: 60 * MINUTE };
/** Reactions: a batch per guest every second (30 a minute), 300 a minute per IP, 1 200 a minute per room. */
const REACT_LIMITS = {
  guest: new RateLimiter([
    { limit: 1, windowMs: 1000 },
    { limit: 30, windowMs: MINUTE },
  ]),
  ip: new RateLimiter([{ limit: 300, windowMs: MINUTE }]),
  room: new RateLimiter([{ limit: 1200, windowMs: MINUTE }]),
};

function limit(limits: typeof REQUEST_LIMITS, token: string, guest: GuestIdentity, now: Date, what: string): void {
  const decision: RateDecision = RateLimiter.takeAll(
    [
      [limits.guest, [guest.key]],
      [limits.ip, [guest.ip]],
      [limits.room, [token]],
    ],
    now.getTime()
  );
  if (!decision.ok) throw new GuestError(429, tooFast(what, decision.retryAfterMs), decision.retryAfterMs);
}

function tooFast(what: string, retryAfterMs: number): string {
  const seconds = Math.ceil(retryAfterMs / 1000);
  return `Easy — ${what}. Try again in ${seconds < 90 ? `${seconds} s` : `${Math.ceil(seconds / 60)} min`}.`;
}

// ─── Owner: a session's request page ────────────────────────────────────────

interface SessionRow {
  id: string;
  gig_id: string | null;
  status: string;
  settings: Record<string, unknown> | null;
}

const sessionNotFound = () => new GigStoreError("not_found", "Session not found. Start the set first: requests need the set saved on the server.");

async function ownSession(db: Db, clientId: string, sessionId: string): Promise<SessionRow> {
  const data = await rows(db.from("perform_sessions").select("id, gig_id, status, settings").eq("id", sessionId).eq("client_id", clientId).maybeSingle(), "load session");
  if (!data) throw sessionNotFound();
  return data as SessionRow;
}

export async function requestLink(db: Db, clientId: string, sessionId: string, { rotate = false } = {}): Promise<string> {
  await ownSession(db, clientId, sessionId);
  return liveShareToken(db, clientId, { session_id: sessionId }, "requests", fail, { rotate });
}

export async function closeRequests(db: Db, clientId: string, sessionId: string): Promise<void> {
  await ownSession(db, clientId, sessionId);
  await revokeShareTokens(db, clientId, { session_id: sessionId }, "requests", fail);
}

const nowOf = (settings: Record<string, unknown> | null): NowPlaying | null => (settings?.requests_now as NowPlaying | null | undefined) ?? null;

/** Tries at writing now playing before giving up on a session whose settings keep changing under it. */
const SETTINGS_ATTEMPTS = 5;

/**
 * Writes `requests_now` into the session's settings, leaving every other key
 * as it is on the server. The crowd screen's publish shares `settings` and
 * also writes on every track change, so the write only lands if the row is
 * unchanged since it was read (`updated_at`, bumped by a trigger); otherwise
 * it reads again and retries.
 */
export async function publishNowPlaying(db: Db, clientId: string, sessionId: string, now: NowPlaying | null): Promise<void> {
  for (let attempt = 0; attempt < SETTINGS_ATTEMPTS; attempt++) {
    const session = (await rows(db.from("perform_sessions").select("settings, updated_at").eq("id", sessionId).eq("client_id", clientId).maybeSingle(), "load session")) as {
      settings: Record<string, unknown> | null;
      updated_at: string;
    } | null;
    if (!session) throw sessionNotFound();
    const settings = { ...(session.settings ?? {}), requests_now: now };
    const { data, error } = await db
      .from("perform_sessions")
      .update({ settings })
      .eq("id", sessionId)
      .eq("client_id", clientId)
      .eq("updated_at", session.updated_at)
      .select("id");
    if (error) fail(error, "publish now playing");
    if ((data ?? []).length > 0) return;
  }
  fail({ message: "the session's settings kept changing" }, "publish now playing");
}

async function reactionTotals(db: Db, clientId: string, sessionId: string, position: number): Promise<ReactionCounts> {
  const events = await rows(
    db.from("perform_events").select("payload").eq("client_id", clientId).eq("session_id", sessionId).eq("type", "crowd_reaction").eq("position", position),
    "load reactions"
  );
  return ((events ?? []) as { payload: unknown }[]).reduce((sum, event) => addCounts(sum, countsFromPayload(event.payload)), { ...EMPTY_COUNTS });
}

export interface SessionQueue {
  pending: GuestRequest[];
  /** Reactions for now playing (the published position). */
  reactions: ReactionCounts;
  position: number | null;
}

export async function sessionQueue(db: Db, clientId: string, sessionId: string): Promise<SessionQueue> {
  const session = await ownSession(db, clientId, sessionId);
  const data = await rows(
    db.from("guest_requests").select(REQUEST_COLUMNS).eq("client_id", clientId).eq("session_id", sessionId).eq("status", "pending").order("created_at", { ascending: true }).limit(100),
    "load requests"
  );
  const now = nowOf(session.settings);
  return {
    pending: ((data ?? []) as Record<string, unknown>[]).map(toGuestRequest),
    reactions: now ? await reactionTotals(db, clientId, sessionId, now.position) : { ...EMPTY_COUNTS },
    position: now?.position ?? null,
  };
}

export async function decideRequest(
  db: Db,
  clientId: string,
  requestId: string,
  { status, score, score_detail }: { status: "accepted" | "dismissed" | "played"; score: number | null; score_detail: Record<string, unknown> | null },
  scope: { session_id: string } | { gig_id: string }
): Promise<GuestRequest> {
  const [column, id] = "session_id" in scope ? ["session_id", scope.session_id] : ["gig_id", scope.gig_id];
  let update = db
    .from("guest_requests")
    .update({ status, ...(score != null && { score }), ...(score_detail && { score_detail }), decided_at: new Date().toISOString() })
    .eq("id", requestId)
    .eq("client_id", clientId)
    .eq(column, id);
  // Played is final: an accept or dismiss sent before the track started, landing after, doesn't move it back.
  if (status !== "played") update = update.neq("status", "played");
  const data = await rows(update.select(REQUEST_COLUMNS).maybeSingle(), "decide request");
  if (data) return toGuestRequest(data as Record<string, unknown>);
  const current = status !== "played" ? await rows(db.from("guest_requests").select(REQUEST_COLUMNS).eq("id", requestId).eq("client_id", clientId).eq(column, id).maybeSingle(), "load request") : null;
  if (!current) throw new GigStoreError("not_found", "Request not found.");
  return toGuestRequest(current as Record<string, unknown>);
}

// ─── Owner: a gig's party playlist ──────────────────────────────────────────

async function ownGig(db: Db, clientId: string, gigId: string): Promise<{ id: string; name: string }> {
  const data = await rows(db.from("gigs").select("id, name").eq("id", gigId).eq("client_id", clientId).maybeSingle(), "load gig");
  if (!data) throw new GigStoreError("not_found", "Gig not found.");
  return data as { id: string; name: string };
}

export async function partyLink(db: Db, clientId: string, gigId: string, { rotate = false } = {}): Promise<string> {
  await ownGig(db, clientId, gigId);
  return liveShareToken(db, clientId, { gig_id: gigId }, "collab", fail, { rotate });
}

export async function closeParty(db: Db, clientId: string, gigId: string): Promise<void> {
  await ownGig(db, clientId, gigId);
  await revokeShareTokens(db, clientId, { gig_id: gigId }, "collab", fail);
}

/**
 * The gig's party link (null while off) and its suggestions: pending ones
 * first (oldest first, up to 300), then the 20 decided most recently. Two
 * queries, so however many a gig has had, new ones still show.
 */
export async function partyQueue(db: Db, clientId: string, gigId: string): Promise<{ token: string | null; suggestions: GuestRequest[] }> {
  await ownGig(db, clientId, gigId);
  const token = await currentShareToken(db, clientId, { gig_id: gigId }, "collab", fail);
  const suggestions = () => db.from("guest_requests").select(REQUEST_COLUMNS).eq("client_id", clientId).eq("gig_id", gigId).eq("kind", "collab");
  const [pending, decided] = await Promise.all([
    rows(suggestions().eq("status", "pending").order("created_at", { ascending: true }).limit(300), "load suggestions"),
    rows(suggestions().neq("status", "pending").order("decided_at", { ascending: false, nullsFirst: false }).limit(20), "load decided suggestions"),
  ]);
  return { token, suggestions: [...(pending ?? []), ...(decided ?? [])].map((row) => toGuestRequest(row as Record<string, unknown>)) };
}

const importTrack = (track: GuestTrack) => ({
  spotify_id: track.spotify_id,
  title: track.name,
  artist: track.artist,
  album: track.album,
  mix: null,
  bpm: track.bpm,
  musical_key: track.musical_key,
  camelot: track.camelot_label,
  genres: [],
  artwork_url: track.image,
  preview_url: track.preview_url,
  duration_ms: track.duration_ms || null,
  popularity: null,
  release_date: null,
  isrc: null,
  sources: [],
});

export async function moderateSuggestion(
  db: DigDb,
  clientId: string,
  gigId: string,
  requestId: string,
  action: "approve" | "reject"
): Promise<{ request: GuestRequest; added: number; benched: number; skipped: number }> {
  const data = await rows(
    db.from("guest_requests").select(REQUEST_COLUMNS).eq("id", requestId).eq("client_id", clientId).eq("gig_id", gigId).eq("kind", "collab").maybeSingle(),
    "load suggestion"
  );
  if (!data) throw new GigStoreError("not_found", "Suggestion not found.");
  const suggestion = toGuestRequest(data as Record<string, unknown>);
  const by = suggestion.guest_name ? `Suggested by ${suggestion.guest_name} on the party playlist` : "Suggested on the party playlist";
  const result = action === "approve" ? await importToPool(db, clientId, gigId, [importTrack(suggestion.track)], by) : { added: 0, benched: 0, skipped: 0 };
  const request = await decideRequest(db, clientId, requestId, { status: action === "approve" ? "accepted" : "dismissed", score: null, score_detail: null }, { gig_id: gigId });
  return { request, added: result.added, benched: result.benched, skipped: result.skipped };
}

// ─── Guests ────────────────────────────────────────────────────────────────

interface GuestScope {
  token: string;
  t: ResolvedShareToken;
  kind: GuestKind;
  session: SessionRow | null;
  gig: { id: string; name: string; gig_date: string | null } | null;
}

const gone = () => new GuestError(404, "This link has expired or was turned off. Ask the DJ for the new one.");

async function guestScope(db: Db, token: string): Promise<GuestScope> {
  const t = await resolveShareToken(db, token, ["requests", "collab"], fail);
  if (!t) throw gone();
  const kind: GuestKind = t.scope === "collab" ? "collab" : "request";
  let session: SessionRow | null = null;
  if (kind === "request") {
    if (!t.session_id) throw gone();
    session = (await rows(db.from("perform_sessions").select("id, gig_id, status, settings").eq("id", t.session_id).eq("client_id", t.client_id).maybeSingle(), "load session")) as SessionRow | null;
    if (!session) throw gone();
  }
  const gigId = kind === "collab" ? t.gig_id : session?.gig_id;
  const gig = gigId
    ? ((await rows(db.from("gigs").select("id, name, gig_date").eq("id", gigId).eq("client_id", t.client_id).maybeSingle(), "load gig")) as GuestScope["gig"])
    : null;
  if (kind === "collab" && !gig) throw gone();
  return { token, t, kind, session, gig };
}

const scopeColumn = (scope: GuestScope): ["session_id" | "gig_id", string] => (scope.kind === "request" ? ["session_id", scope.session!.id] : ["gig_id", scope.gig!.id]);

export async function guestView(db: Db, token: string, guest: GuestIdentity): Promise<GuestView> {
  const scope = await guestScope(db, token);
  const [column, id] = scopeColumn(scope);
  const data = await rows(
    db
      .from("guest_requests")
      .select("id, title, artist, status, created_at")
      .eq("client_id", scope.t.client_id)
      .eq(column, id)
      .eq("guest_fingerprint", guest.key)
      .order("created_at", { ascending: false })
      .limit(10),
    "load guest requests"
  );
  const now = scope.session ? nowOf(scope.session.settings) : null;
  const live = scope.session?.status === "live" && now != null;
  return {
    kind: scope.kind,
    title: scope.gig?.name ?? null,
    gig_date: scope.gig?.gig_date ?? null,
    live,
    now: live && now!.show ? { name: now!.track.name, artist: now!.track.artist, image: now!.track.image } : null,
    position: live ? now!.position : null,
    mine: ((data ?? []) as { id: string; title: string; artist: string; status: GuestRequest["status"]; created_at: string }[]).map((r) => ({
      id: r.id,
      name: r.title,
      artist: r.artist,
      status: r.status,
      created_at: r.created_at,
    })),
  };
}

/** BPM/key for a requested track; `null` fields when the pipeline has nothing within the time. */
export type Enrich = (track: GuestSubmit["track"]) => Promise<{ bpm: number | null; musical_key: string | null; camelot_label: string | null }>;

const ENRICH_TIMEOUT_MS = 6000;
const NO_READING = { bpm: null, musical_key: null, camelot_label: null };

/**
 * A guest's track reading. A cached one is free. A lookup can call paid
 * providers (SoundNet on RapidAPI), and anyone holding the link can ask, so
 * lookups count on the shared daily counter per link
 * (`GUEST_LOOKUPS_PER_LINK_DAILY`, default 40) and for the site
 * (`GUEST_LOOKUPS_SITE_DAILY`, default 400); over either, or on Vercel
 * without the counter, the request goes in without BPM/key.
 */
async function guestReading(token: string, track: GuestSubmit["track"], enrich: Enrich): ReturnType<Enrich> {
  const cached = await getCachedTrackAnalysis(track.id).catch(() => null);
  if (cached && ((cached.bpm != null && cached.musicalKey != null) || isFreshNegativeCache(cached))) {
    return { bpm: cached.bpm, musical_key: cached.musicalKey, camelot_label: cached.camelot?.label ?? null };
  }
  const allowed =
    (await takeDailyRun(`guest-lookup:${hashKey(token)}`, int(process.env.GUEST_LOOKUPS_PER_LINK_DAILY, 40), { paid: true })) &&
    (await takeDailyRun("guest-lookup", int(process.env.GUEST_LOOKUPS_SITE_DAILY, 400), { paid: true }));
  return allowed ? enrich(track) : NO_READING;
}

export const enrichWithPipeline: Enrich = async (track) => {
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), ENRICH_TIMEOUT_MS));
  const analysis = await Promise.race([
    fetchTrackAudioAnalysis({ spotify_id: track.id, title: track.name, artist: track.artist, duration_ms: track.duration_ms, artwork_url: track.image, isrc: track.isrc, release_date: track.release_date }).catch(() => null),
    timeout,
  ]);
  return { bpm: analysis?.bpm ?? null, musical_key: analysis?.musicalKey ?? null, camelot_label: analysis?.camelot?.label ?? null };
};

export async function submitGuest(
  db: Db,
  token: string,
  guest: GuestIdentity,
  input: GuestSubmit,
  { enrich = enrichWithPipeline, now = new Date() }: { enrich?: Enrich; now?: Date } = {}
): Promise<{ request: GuestRequest; duplicate: boolean }> {
  for (const text of [input.guest_name, input.message]) if (checkText(text)) throw new GuestError(422, PROFANITY_MESSAGE);
  for (const text of [input.track.name, input.track.artist]) if (checkText(text) === "slur") throw new GuestError(422, "That one can't go on the list.");

  const scope = await guestScope(db, token);
  if (scope.kind === "request" && scope.session?.status === "ended") throw new GuestError(409, "The set has ended — thanks for coming!");
  const [column, id] = scopeColumn(scope);
  const durable = scope.kind === "request" ? DURABLE_REQUESTS : DURABLE_COLLAB;
  const what = scope.kind === "request" ? "the DJ has your requests" : "that's a lot of suggestions";
  // The in-memory limits first: they cost nothing, and they also cover repeats of a track already listed.
  limit(scope.kind === "request" ? REQUEST_LIMITS : COLLAB_LIMITS, token, guest, now, what);

  // Already on this list (pending or taken)? Say so instead of adding it twice. A gig's set requests carry its gig_id too, hence the kind.
  const existing = await rows(
    db
      .from("guest_requests")
      .select(REQUEST_COLUMNS)
      .eq("client_id", scope.t.client_id)
      .eq(column, id)
      .eq("kind", scope.kind)
      .eq("spotify_id", input.track.id)
      .in("status", ["pending", "accepted"])
      .limit(1),
    "check duplicates"
  );
  const first = (existing ?? []) as Record<string, unknown>[];
  if (first.length > 0) return { request: toGuestRequest(first[0]), duplicate: true };

  const recent = await rows(
    db
      .from("guest_requests")
      .select("created_at")
      .eq("client_id", scope.t.client_id)
      .eq(column, id)
      .eq("guest_fingerprint", guest.key)
      .gte("created_at", new Date(now.getTime() - durable.windowMs).toISOString()),
    "count guest requests"
  );
  const times = ((recent ?? []) as { created_at: string }[]).map((r) => Date.parse(r.created_at)).sort((a, b) => a - b);
  if (times.length >= durable.limit) {
    const retryAfterMs = Math.max(1000, times[times.length - durable.limit] + durable.windowMs - now.getTime());
    throw new GuestError(429, tooFast(what, retryAfterMs), retryAfterMs);
  }

  const reading = await guestReading(token, input.track, enrich);
  const track: GuestTrack = {
    spotify_id: input.track.id,
    name: input.track.name,
    artist: input.track.artist,
    album: input.track.album,
    image: input.track.image,
    bpm: reading.bpm,
    original_bpm: reading.bpm,
    musical_key: reading.musical_key,
    camelot_label: reading.camelot_label,
    duration_ms: input.track.duration_ms,
    preview_url: input.track.preview_url,
  };
  const row = {
    id: randomUUID(),
    client_id: scope.t.client_id,
    session_id: scope.session?.id ?? null,
    gig_id: scope.kind === "collab" ? scope.gig!.id : (scope.session?.gig_id ?? null),
    kind: scope.kind,
    status: "pending",
    spotify_id: track.spotify_id,
    title: track.name,
    artist: track.artist,
    track,
    guest_name: input.guest_name,
    message: input.message,
    guest_fingerprint: guest.key,
    created_at: now.toISOString(),
  };
  const data = await rows(db.from("guest_requests").insert(row).select(REQUEST_COLUMNS).single(), "save request");
  return { request: toGuestRequest(data as unknown as Record<string, unknown>), duplicate: false };
}

export async function reactGuest(db: Db, token: string, guest: GuestIdentity, counts: ReactionCounts, now = new Date(), position: number | null = null): Promise<{ reactions: ReactionCounts }> {
  const scope = await guestScope(db, token);
  const playing = scope.session ? nowOf(scope.session.settings) : null;
  if (scope.kind !== "request" || !scope.session || scope.session.status !== "live" || !playing) throw new GuestError(409, "Nothing's playing right now — tap again when the music's on.");
  // Taps batched just before the DJ moved on were for the last track: they don't land on the new one.
  if (position != null && position !== playing.position) throw new GuestError(409, "The DJ just moved on — those taps were for the last track.");
  limit(REACT_LIMITS, token, guest, now, "that's a lot of tapping");
  const { error } = await db.from("perform_events").insert({
    id: randomUUID(),
    client_id: scope.t.client_id,
    session_id: scope.session.id,
    type: "crowd_reaction",
    at: now.toISOString(),
    position: playing.position,
    source: "crowd",
    spotify_id: playing.track.spotify_id || null,
    track: snapshotTrack(playing.track),
    payload: { counts },
  });
  if (error) fail(error, "save reaction");
  return { reactions: await reactionTotals(db, scope.t.client_id, scope.session.id, playing.position) };
}
