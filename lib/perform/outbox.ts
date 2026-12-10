/**
 * The perform log's outbox: Perform mode writes every session start, event
 * and end here first (this browser's localStorage), and `flushOutbox`
 * uploads them to the perform API in order — create the session, log its
 * events in batches, then record its end. Nothing is lost when the network
 * drops or the database can't take the log yet: entries stay until the
 * server has them, and the next flush (on a timer, when the browser comes
 * back online, or on the next visit) carries on. Ids are made in the browser
 * and the server ignores repeats, so retries never double an entry.
 *
 * Flush outcomes (`LogStatus`): `saved` (the outbox is empty), `saving`
 * (more to send), `offline` (the network or server failed; retry later) and
 * `local` (503 `needs_migration`/`unconfigured`: the database can't take the
 * log, so it stays in this browser). A refused request (400/404: the gig
 * was deleted, a malformed batch) drops what it carried with a warning — a
 * refused session create drops its whole entry — so one bad entry can't
 * block the rest.
 *
 * When this browser's storage refuses a write (full, or blocked), the
 * sessions it couldn't take are held in memory for the page view, laid over
 * what storage holds (so other tabs' entries still show and are never
 * written away), so the log still uploads and `saved` still means the
 * server has it; only a reload before the upload loses it.
 *
 * Pure apart from the injected `store` and `send`. Used by
 * `lib/perform/use-perform-log.ts`. Key exports: `flushOutbox`, `enqueue`,
 * `pendingCount`, `readOutbox`, `writeOutbox`, `browserOutboxStore`,
 * `OUTBOX_KEY`, `Outbox`, `OutboxEntry`, `LogStatus`, `SendResult`.
 */
import { MAX_EVENTS_PER_REQUEST, type CreateSessionInput, type PerformLogEvent } from "@/lib/perform/model";

export const OUTBOX_KEY = "mixinkey:perform-outbox";

export interface OutboxEntry {
  /** The session to create, until the server has it. */
  create: CreateSessionInput | null;
  events: PerformLogEvent[];
  /** The end to record once the events are in. */
  end: { ended_at: string } | null;
}

/** Entries by session id, oldest first. */
export type Outbox = Record<string, OutboxEntry>;

export type LogStatus = "saved" | "saving" | "offline" | "local";

export interface SendResult {
  status: number;
  code?: string | null;
}

export type Send = (method: "POST" | "PATCH", path: string, body: unknown) => Promise<SendResult>;

export interface OutboxStore {
  read(): Outbox;
  write(outbox: Outbox): void;
}

/**
 * Per storage, for this page view: the sessions this page changed but the
 * storage refused to hold, as they should read (null: removed). Reads lay
 * them over what the storage holds now, so entries other tabs store
 * meanwhile still show, and the next write that succeeds keeps them.
 */
const unsaved = new WeakMap<object, Map<string, OutboxEntry | null>>();

function stored(storage: Pick<Storage, "getItem">): Outbox {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(OUTBOX_KEY) ?? "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Outbox) : {};
  } catch {
    return {};
  }
}

export function readOutbox(storage: Pick<Storage, "getItem">): Outbox {
  const outbox = stored(storage);
  const held = unsaved.get(storage);
  if (!held) return outbox;
  const merged: Outbox = { ...outbox };
  for (const [id, entry] of held) {
    if (entry) merged[id] = entry;
    else delete merged[id];
  }
  return merged;
}

export function writeOutbox(storage: Pick<Storage, "getItem" | "setItem" | "removeItem">, outbox: Outbox): void {
  try {
    if (Object.keys(outbox).length === 0) storage.removeItem(OUTBOX_KEY);
    else storage.setItem(OUTBOX_KEY, JSON.stringify(outbox));
    unsaved.delete(storage);
  } catch {
    // Storage full or blocked: hold the sessions that differ from what it has, so this page view still uploads them.
    const current = stored(storage);
    const held = new Map(unsaved.get(storage));
    for (const id of new Set([...Object.keys(current), ...Object.keys(outbox), ...held.keys()])) {
      const mine = outbox[id] ?? null;
      if (JSON.stringify(mine) === JSON.stringify(current[id] ?? null)) held.delete(id);
      else held.set(id, mine);
    }
    unsaved.set(storage, held);
  }
}

export function enqueue(outbox: Outbox, sessionId: string, add: Partial<OutboxEntry>): Outbox {
  const entry = outbox[sessionId] ?? { create: null, events: [], end: null };
  return {
    ...outbox,
    [sessionId]: {
      create: add.create ?? entry.create,
      events: add.events ? [...entry.events, ...add.events] : entry.events,
      end: add.end ?? entry.end,
    },
  };
}

/** Uploads still waiting: a session create, an end and each event count one. */
export function pendingCount(outbox: Outbox): number {
  return Object.values(outbox).reduce((n, e) => n + (e.create ? 1 : 0) + (e.end ? 1 : 0) + e.events.length, 0);
}

const ok = (result: SendResult) => result.status >= 200 && result.status < 300;
const keptLocal = (result: SendResult) => result.status === 503 && (result.code === "needs_migration" || result.code === "unconfigured");

/** Re-reads the outbox, applies `change` to one entry (dropping it once empty) and writes it back. */
function update(store: OutboxStore, sessionId: string, change: (entry: OutboxEntry) => OutboxEntry | null) {
  const outbox = store.read();
  const entry = outbox[sessionId];
  if (!entry) return;
  const next = change(entry);
  const rest = Object.fromEntries(Object.entries(outbox).filter(([id]) => id !== sessionId));
  store.write(next && (next.create || next.end || next.events.length > 0) ? { ...outbox, [sessionId]: next } : rest);
}

type Outcome = "next" | "dropped" | Exclude<LogStatus, "saved" | "saving">;

/** Sends one request; on success applies `done` to the entry, on a 400/404 applies `drop` (null drops the whole entry). */
async function step(
  store: OutboxStore,
  sessionId: string,
  request: () => Promise<SendResult>,
  done: (entry: OutboxEntry) => OutboxEntry,
  drop: (entry: OutboxEntry) => OutboxEntry | null
): Promise<Outcome> {
  let result: SendResult;
  try {
    result = await request();
  } catch {
    return "offline";
  }
  if (ok(result)) {
    update(store, sessionId, done);
    return "next";
  }
  if (keptLocal(result)) return "local";
  if (result.status === 400 || result.status === 404) {
    console.warn(`[perform] the server refused part of the log for session ${sessionId} (${result.status}); dropping it`);
    update(store, sessionId, drop);
    return "dropped";
  }
  return "offline";
}

export async function flushOutbox(store: OutboxStore, send: Send): Promise<LogStatus> {
  const entryOf = (sessionId: string) => store.read()[sessionId];
  sessions: for (const sessionId of Object.keys(store.read())) {
    const path = `/api/perform/sessions/${sessionId}`;

    const create = entryOf(sessionId)?.create;
    if (create) {
      // Without its session nothing else in the entry can land: a refused create drops it all.
      const outcome = await step(store, sessionId, () => send("POST", "/api/perform/sessions", create), (e) => ({ ...e, create: null }), () => null);
      if (outcome === "dropped") continue;
      if (outcome !== "next") return outcome;
    }

    // Each batch re-reads the entry: Perform mode may add events while a request is in flight.
    for (let batch = entryOf(sessionId)?.events.slice(0, MAX_EVENTS_PER_REQUEST) ?? []; batch.length > 0; batch = entryOf(sessionId)?.events.slice(0, MAX_EVENTS_PER_REQUEST) ?? []) {
      const sent = new Set(batch.map((e) => e.id));
      const events = batch.map((e) => ({ ...e, at: new Date(e.at).toISOString() }));
      const without = (e: OutboxEntry) => ({ ...e, events: e.events.filter((x) => !sent.has(x.id)) });
      const outcome = await step(store, sessionId, () => send("POST", `${path}/events`, { events }), without, without);
      if (outcome === "dropped" && !entryOf(sessionId)) continue sessions;
      if (outcome !== "next" && outcome !== "dropped") return outcome;
    }

    const end = entryOf(sessionId)?.end;
    if (end) {
      const outcome = await step(store, sessionId, () => send("PATCH", path, { status: "ended", ended_at: end.ended_at }), (e) => ({ ...e, end: null }), (e) => ({ ...e, end: null }));
      if (outcome !== "next" && outcome !== "dropped") return outcome;
    }
  }
  return pendingCount(store.read()) === 0 ? "saved" : "saving";
}

/**
 * The outbox in this browser's storage. Where merely touching storage throws
 * (the browser blocks it: `SecurityError`), it's kept in memory for the page
 * view instead, so Perform mode still logs and uploads the set.
 */
export function browserOutboxStore(storage: () => Pick<Storage, "getItem" | "setItem" | "removeItem">): OutboxStore {
  let held: Outbox = {};
  const open = () => {
    try {
      return storage();
    } catch {
      return null;
    }
  };
  return {
    read: () => {
      const s = open();
      return s ? readOutbox(s) : held;
    },
    write: (outbox) => {
      const s = open();
      if (s) writeOutbox(s, outbox);
      else held = outbox;
    },
  };
}
