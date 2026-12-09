"use client";

/**
 * Perform mode's log writer: `recordPerformLog` puts a session's start,
 * events and end in the outbox (`lib/perform/outbox.ts`, localStorage) and
 * flushes it to the perform API soon after; failed uploads retry every
 * `RETRY_MS`, when the browser comes back online and when the tab is shown
 * again. While the database can't take the log (`local`), entries stay in
 * this browser and the next visit tries again. One writer and one flush at
 * a time per tab; other tabs can flush the same outbox safely (the server
 * ignores repeats). `usePerformLog` reads its status for the UI;
 * `flushPerformLog` uploads what's waiting right away (the post-set review
 * calls it before reading the log, so a set just ended is all there).
 *
 * Key exports: `recordPerformLog`, `flushPerformLog`, `usePerformLog`,
 * `PerformLogState`.
 */
import { useSyncExternalStore } from "react";
import { enqueue, flushOutbox, pendingCount, readOutbox, writeOutbox, type LogStatus, type OutboxEntry, type OutboxStore, type Send } from "@/lib/perform/outbox";
import { visitorFetch } from "@/lib/visitor-id";

const FLUSH_DELAY_MS = 250;
const RETRY_MS = 15_000;

const store: OutboxStore = {
  read: () => (typeof window === "undefined" ? {} : readOutbox(localStorage)),
  write: (outbox) => writeOutbox(localStorage, outbox),
};

const send: Send = async (method, path, body) => {
  const res = await visitorFetch(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as { code?: string };
  return { status: res.status, code: data.code ?? null };
};

let inFlight: Promise<LogStatus> | null = null;

/** One flush at a time in this tab; a flush asked for while one runs waits for it and runs again. */
async function flushOnce(): Promise<LogStatus> {
  while (inFlight) await inFlight.catch(() => undefined);
  inFlight = flushOutbox(store, send).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

export interface PerformLogState {
  status: LogStatus;
  /** Uploads waiting in this browser. */
  pending: number;
}

// One writer per tab: the outbox is per browser, not per component.
let snapshot: PerformLogState = { status: "saved", pending: 0 };
let timer: number | null = null;
const listeners = new Set<() => void>();

function publish(status: LogStatus) {
  snapshot = { status, pending: pendingCount(store.read()) };
  for (const listener of listeners) listener();
}

function schedule(delay = FLUSH_DELAY_MS) {
  if (timer != null) window.clearTimeout(timer);
  timer = window.setTimeout(async () => {
    timer = null;
    const result = await flushOnce();
    publish(result);
    // More arrived while sending, or the network failed: go again (soon, or after a pause).
    if (result === "saving") schedule();
    else if (result === "offline") schedule(RETRY_MS);
  }, delay);
}

/** Puts a session's start, events and end in the outbox and uploads them soon. */
export function recordPerformLog(sessionId: string, add: Partial<OutboxEntry>) {
  store.write(enqueue(store.read(), sessionId, add));
  // Kept local: the database can't take the log on this page view, so don't ask again until the next one.
  if (snapshot.status === "local") return publish("local");
  publish("saving");
  schedule();
}

/** Uploads what's waiting in the outbox now, until it's empty or can't go further; the outcome. */
export async function flushPerformLog(): Promise<LogStatus> {
  while (pendingCount(store.read()) > 0) {
    const result = await flushOnce();
    publish(result);
    if (result !== "saving") return result;
  }
  return "saved";
}

const retry = () => snapshot.status !== "saved" && schedule(0);
const onVisible = () => document.visibilityState === "visible" && retry();

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    // Whatever an earlier visit left behind goes up now.
    if (pendingCount(store.read()) > 0) {
      publish("saving");
      schedule(0);
    }
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", onVisible);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    window.removeEventListener("online", retry);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

const SERVER_SNAPSHOT: PerformLogState = { status: "saved", pending: 0 };

export function usePerformLog(): PerformLogState {
  return useSyncExternalStore(subscribe, () => snapshot, () => SERVER_SNAPSHOT);
}
