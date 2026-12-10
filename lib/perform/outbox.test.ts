import { afterEach, describe, expect, it, vi } from "vitest";
import type { PerformLogEvent } from "@/lib/perform/model";
import { browserOutboxStore, enqueue, flushOutbox, OUTBOX_KEY, pendingCount, readOutbox, writeOutbox, type Outbox, type Send, type SendResult } from "@/lib/perform/outbox";

const SESSION = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

const event = (n: number): PerformLogEvent => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  type: "track_started",
  at: 1_700_000_000_000 + n,
  position: n,
  from_position: null,
  deck: null,
  source: "manual",
  confidence: null,
  spotify_id: null,
  track: null,
  payload: {},
});

const create = { id: SESSION, gig_id: null, setlist_id: null, mode: "perform" as const, plan: [], settings: {}, started_at: "2026-12-09T21:30:00.000Z" };

function memory(initial: Outbox = {}) {
  let outbox = initial;
  return { read: () => outbox, write: (next: Outbox) => void (outbox = next) };
}

/** A fake API: answers by path, records every request. */
function api(answer: (method: string, path: string, body: { events?: PerformLogEvent[] }) => SendResult | Error = () => ({ status: 200 })) {
  const calls: string[] = [];
  const send: Send = async (method, path, body) => {
    const b = body as { events?: PerformLogEvent[] };
    calls.push(`${method} ${path}${b.events ? ` ×${b.events.length}` : ""}`);
    const result = answer(method, path, b);
    if (result instanceof Error) throw result;
    return result;
  };
  return { calls, send };
}

afterEach(() => vi.restoreAllMocks());

describe("outbox", () => {
  it("enqueues per session and counts what's waiting", () => {
    let outbox = enqueue({}, SESSION, { create, events: [event(1)] });
    outbox = enqueue(outbox, SESSION, { events: [event(2)], end: { ended_at: "2026-12-09T23:00:00.000Z" } });
    expect(outbox[SESSION].events.map((e) => e.position)).toEqual([1, 2]);
    expect(outbox[SESSION].create).toBe(create);
    expect(pendingCount(outbox)).toBe(4);
  });

  it("survives in storage, and ignores garbage", () => {
    const storage = new Map<string, string>();
    const fake = { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v), removeItem: (k: string) => void storage.delete(k) };
    writeOutbox(fake, enqueue({}, SESSION, { events: [event(1)] }));
    expect(readOutbox(fake)[SESSION].events).toHaveLength(1);
    writeOutbox(fake, {});
    expect(storage.has(OUTBOX_KEY)).toBe(false);
    storage.set(OUTBOX_KEY, "[1,2");
    expect(readOutbox(fake)).toEqual({});
  });

  it("still uploads what a full storage refused, and says saved only once the server has it", async () => {
    const stored = new Map<string, string>();
    const full = {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: () => {
        throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      },
      removeItem: (k: string) => void stored.delete(k),
    };
    const store = { read: () => readOutbox(full), write: (next: Outbox) => writeOutbox(full, next) };
    store.write(enqueue(store.read(), SESSION, { create, events: [event(1), event(2)] }));
    expect(pendingCount(store.read())).toBe(3);

    const offline = api(() => new Error("offline"));
    expect(await flushOutbox(store, offline.send)).toBe("offline");
    expect(pendingCount(store.read())).toBe(3);

    const { calls, send } = api();
    expect(await flushOutbox(store, send)).toBe("saved");
    expect(calls).toEqual(["POST /api/perform/sessions", `POST /api/perform/sessions/${SESSION}/events ×2`]);
    expect(store.read()).toEqual({});
  });

  it("while holding its own entries in memory, still sees and keeps what another tab stores", async () => {
    const stored = new Map<string, string>();
    let full = true;
    const shared = {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (full) throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
        stored.set(k, v);
      },
      removeItem: (k: string) => void stored.delete(k),
    };
    const tab = { read: () => readOutbox(shared), write: (next: Outbox) => writeOutbox(shared, next) };
    tab.write(enqueue(tab.read(), SESSION, { create, events: [event(1)] }));

    // Space frees up, and another tab stores its own session's log.
    full = false;
    stored.set(OUTBOX_KEY, JSON.stringify(enqueue({}, OTHER, { create: { ...create, id: OTHER }, events: [event(2)] })));
    expect(Object.keys(tab.read()).sort()).toEqual([SESSION, OTHER].sort());

    // Offline: nothing is dropped, ours or theirs.
    expect(await flushOutbox(tab, api(() => new Error("offline")).send)).toBe("offline");
    expect(pendingCount(tab.read())).toBe(4);
    expect(Object.keys(readOutbox(shared)).sort()).toEqual([SESSION, OTHER].sort());

    const { calls, send } = api();
    expect(await flushOutbox(tab, send)).toBe("saved");
    expect(calls.filter((c) => c === "POST /api/perform/sessions")).toHaveLength(2);
    expect(calls).toContain(`POST /api/perform/sessions/${OTHER}/events ×1`);
    expect(stored.has(OUTBOX_KEY)).toBe(false);
  });

  it("flushes in order: create, events in batches of 100 (with ISO times), then the end", async () => {
    const events = Array.from({ length: 150 }, (_, i) => event(i));
    const store = memory(enqueue({}, SESSION, { create, events, end: { ended_at: "2026-12-09T23:00:00.000Z" } }));
    const sent: unknown[] = [];
    const { calls, send } = api((_m, _p, body) => {
      if (body.events) sent.push(body.events[0].at);
      return { status: 201 };
    });
    expect(await flushOutbox(store, send)).toBe("saved");
    expect(calls).toEqual([
      "POST /api/perform/sessions",
      `POST /api/perform/sessions/${SESSION}/events ×100`,
      `POST /api/perform/sessions/${SESSION}/events ×50`,
      `PATCH /api/perform/sessions/${SESSION}`,
    ]);
    expect(sent[0]).toBe(new Date(1_700_000_000_000).toISOString());
    expect(store.read()).toEqual({});
  });

  it("keeps everything when offline, and doesn't send events before their session exists", async () => {
    const store = memory(enqueue({}, SESSION, { create, events: [event(1)] }));
    const { calls, send } = api(() => new TypeError("Failed to fetch"));
    expect(await flushOutbox(store, send)).toBe("offline");
    expect(calls).toEqual(["POST /api/perform/sessions"]);
    expect(pendingCount(store.read())).toBe(2);
    expect(await flushOutbox(store, api(() => ({ status: 502 })).send)).toBe("offline");
  });

  it("keeps the log in this browser when the database needs the update", async () => {
    const store = memory(enqueue({}, SESSION, { create, events: [event(1)] }));
    const { send } = api(() => ({ status: 503, code: "needs_migration" }));
    expect(await flushOutbox(store, send)).toBe("local");
    expect(pendingCount(store.read())).toBe(2);
  });

  it("drops a refused session (its gig was deleted) and carries on with the next one", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const store = memory(enqueue(enqueue({}, SESSION, { create, events: [event(1)] }), OTHER, { events: [event(2)] }));
    const { calls, send } = api((method, path) => (path === "/api/perform/sessions" ? { status: 404 } : { status: 200 }));
    expect(await flushOutbox(store, send)).toBe("saved");
    expect(calls).toEqual(["POST /api/perform/sessions", `POST /api/perform/sessions/${OTHER}/events ×1`]);
  });

  it("drops only a refused batch of events, then records the end", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const store = memory(enqueue({}, SESSION, { events: [event(1)], end: { ended_at: "2026-12-09T23:00:00.000Z" } }));
    const { calls, send } = api((method) => (method === "POST" ? { status: 400 } : { status: 200 }));
    expect(await flushOutbox(store, send)).toBe("saved");
    expect(calls).toEqual([`POST /api/perform/sessions/${SESSION}/events ×1`, `PATCH /api/perform/sessions/${SESSION}`]);
  });

  it("sends events added while a request was in flight, and never resends the ones already sent", async () => {
    const store = memory(enqueue({}, SESSION, { events: [event(1)] }));
    let first = true;
    const { calls, send } = api(() => {
      if (first) {
        first = false;
        store.write(enqueue(store.read(), SESSION, { events: [event(2)] }));
      }
      return { status: 200 };
    });
    expect(await flushOutbox(store, send)).toBe("saved");
    expect(calls).toEqual([`POST /api/perform/sessions/${SESSION}/events ×1`, `POST /api/perform/sessions/${SESSION}/events ×1`]);
  });
});

describe("browserOutboxStore", () => {
  const blocked = () => {
    throw new DOMException("The operation is insecure.", "SecurityError");
  };

  it("keeps the log in memory when the browser blocks storage, so Perform mode still logs and uploads it", async () => {
    const store = browserOutboxStore(blocked);
    expect(store.read()).toEqual({});
    store.write(enqueue(store.read(), SESSION, { create, events: [event(1)] }));
    expect(pendingCount(store.read())).toBe(2);

    const { calls, send } = api();
    expect(await flushOutbox(store, send)).toBe("saved");
    expect(calls).toEqual(["POST /api/perform/sessions", `POST /api/perform/sessions/${SESSION}/events ×1`]);
    expect(store.read()).toEqual({});
  });

  it("uses the browser's storage when it's there", () => {
    const stored = new Map<string, string>();
    const storage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k) };
    const store = browserOutboxStore(() => storage);
    store.write(enqueue({}, SESSION, { events: [event(1)] }));
    expect(readOutbox(storage)[SESSION].events).toHaveLength(1);
    expect(stored.has(OUTBOX_KEY)).toBe(true);
  });
});
