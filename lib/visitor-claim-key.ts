/**
 * This browser's claim key for its visitor id: the proof, beyond the id
 * itself, that it's the browser the id belongs to (code review pr31-3). An
 * account can claim or merge an id only with its key
 * (`lib/account/claim-key.ts`), so someone who learns an id can't take it.
 *
 * One random key per visitor id, in localStorage next to it (memory when
 * storage is blocked), never in a URL. `registerClaimKey` sends it once per
 * id (`POST /api/account/key`; the first key registered for an id stays);
 * the app shell calls it on every page, and the account calls await it.
 * `claimKeyHeaders` adds `x-claim-key` for the account routes only.
 *
 * Browser only. Key exports: `claimKeyHeaders`, `registerClaimKey`,
 * `ClaimKeyRegistrar`.
 */
"use client";

import { useEffect } from "react";
import { peekVisitorClientId, visitorRequestHeaders } from "@/lib/visitor-id";

const KEY_PREFIX = "mixinkey:claim-key:";
const REGISTERED_PREFIX = "mixinkey:claim-key-registered:";
const memory = new Map<string, string>();
const pending = new Map<string, Promise<void>>();

function newKey(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function stored(name: string): string | null {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}

function store(name: string, value: string): void {
  try {
    localStorage.setItem(name, value);
  } catch {
    // Storage blocked: kept in memory for this tab.
  }
}

/** `visitorId`'s key, made the first time it's asked for. */
function keyFor(visitorId: string): string {
  const key = memory.get(visitorId) ?? stored(KEY_PREFIX + visitorId) ?? newKey();
  memory.set(visitorId, key);
  store(KEY_PREFIX + visitorId, key);
  return key;
}

/** `x-claim-key` (with the visitor id) for this browser's current id; for the account routes only. */
export function claimKeyHeaders(init?: HeadersInit): Headers {
  const headers = visitorRequestHeaders(init);
  const visitorId = peekVisitorClientId();
  if (visitorId) headers.set("x-claim-key", keyFor(visitorId));
  return headers;
}

/**
 * Registers this browser's key for its current visitor id, once per id
 * (remembered after the server takes it, or answers the id is claimed or
 * another key holds it). Does nothing before the browser has an id. Never
 * throws: a failure (no database yet, offline) is retried on the next page.
 */
export function registerClaimKey(): Promise<void> {
  const visitorId = peekVisitorClientId();
  if (!visitorId || stored(REGISTERED_PREFIX + visitorId)) return Promise.resolve();
  const running = pending.get(visitorId);
  if (running) return running;
  const run = fetch("/api/account/key", { method: "POST", cache: "no-store", headers: claimKeyHeaders() })
    .then(async (res) => {
      // Read to the end: Chrome keeps a fetch with an unread body open.
      await res.text().catch(() => "");
      // 409: another browser holds the id's key; asking again won't change that.
      if (res.ok || res.status === 409) store(REGISTERED_PREFIX + visitorId, "1");
    })
    .catch(() => {})
    .finally(() => pending.delete(visitorId));
  pending.set(visitorId, run);
  return run;
}

/** Mounted once in the app shell: registers the claim key after the page has its visitor id. Renders nothing. */
export function ClaimKeyRegistrar(): null {
  useEffect(() => {
    void registerClaimKey();
  }, []);
  return null;
}
