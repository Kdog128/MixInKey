"use client";

/**
 * The guest pages' link to MixInKey (React): this phone's random device id
 * (`x-guest-device`, only ever hashed on the server, so one guest's limits
 * aren't shared with everyone on the venue's Wi-Fi), the page's view polled
 * every `VIEW_POLL_MS` while visible (`GET /api/guest/<token>`) until the link
 * turns out to be gone, and the two
 * things a guest can do: send a request or suggestion (`POST`), and send a
 * batch of reactions (`POST …/react`).
 *
 * Key exports: `useGuestView`, `sendRequest`, `sendReactions`, `GuestSend`.
 */
import { useCallback, useEffect, useState } from "react";
import type { GuestSubmitInput, GuestView, ReactionCounts } from "@/lib/requests/model";

const DEVICE_KEY = "mixinkey:guest-device";
const VIEW_POLL_MS = 5000;

function deviceId(): string {
  try {
    const known = localStorage.getItem(DEVICE_KEY);
    if (known) return known;
    const id = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return "no-storage";
  }
}

const guestFetch = (path: string, init: RequestInit = {}) =>
  fetch(path, { ...init, cache: "no-store", headers: { "Content-Type": "application/json", "x-guest-device": deviceId(), ...init.headers } });

export type GuestLoad = { status: "loading" } | { status: "ready"; view: GuestView } | { status: "gone"; message: string } | { status: "error"; message: string };

export function useGuestView(token: string) {
  const [load, setLoad] = useState<GuestLoad>({ status: "loading" });

  const refresh = useCallback(async () => {
    const res = await guestFetch(`/api/guest/${token}`).catch(() => null);
    const body = (await res?.json().catch(() => null)) as (GuestView & { error?: string }) | null;
    if (res?.ok && body) return setLoad({ status: "ready", view: body });
    if (res?.status === 404) return setLoad({ status: "gone", message: body?.error ?? "This link has expired." });
    // Keep showing the last view through a blip; only say so when there's nothing to show.
    setLoad((current) => (current.status === "ready" ? current : { status: "error", message: body?.error ?? "Can't reach the DJ right now. Check your connection." }));
  }, [token]);

  // A dead link stays dead (turned off, or expired): stop asking.
  const gone = load.status === "gone";
  useEffect(() => {
    if (gone) return;
    const first = window.setTimeout(() => void refresh(), 0);
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, VIEW_POLL_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [refresh, gone]);

  return { load, refresh };
}

export type GuestSend = { ok: true; duplicate: boolean } | { ok: false; message: string; retryAfterMs: number | null };

export async function sendRequest(token: string, input: GuestSubmitInput): Promise<GuestSend> {
  const res = await guestFetch(`/api/guest/${token}`, { method: "POST", body: JSON.stringify(input) }).catch(() => null);
  const body = (await res?.json().catch(() => null)) as { duplicate?: boolean; error?: string; retry_after_ms?: number } | null;
  if (res?.ok) return { ok: true, duplicate: body?.duplicate === true };
  return { ok: false, message: body?.error ?? "Couldn't send that. Check your connection and try again.", retryAfterMs: body?.retry_after_ms ?? null };
}

export async function sendReactions(token: string, counts: ReactionCounts): Promise<{ reactions: ReactionCounts } | { error: string }> {
  const res = await guestFetch(`/api/guest/${token}/react`, { method: "POST", body: JSON.stringify({ counts }) }).catch(() => null);
  const body = (await res?.json().catch(() => null)) as { reactions?: ReactionCounts; error?: string } | null;
  return res?.ok && body?.reactions ? { reactions: body.reactions } : { error: body?.error ?? "Couldn't send that." };
}
