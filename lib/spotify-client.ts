/**
 * The browser side of the Spotify connection: its status (asked once per
 * page from `GET /api/me/spotify` and shared by every component that needs
 * it), connect and disconnect, what a sign-in redirect came back with, and
 * the playlist export. Tokens never come here; the server holds them in a
 * sealed cookie (`lib/spotify-session.ts`).
 *
 * Used by Settings (`components/settings/spotify-connection.tsx`), the
 * search box's recently played, the export dialog's Spotify target and the
 * app shell's sign-in return. Key exports: `useSpotifyStatus`,
 * `fetchSpotifyStatus`, `spotifyConnectUrl`, `disconnectSpotify`,
 * `takeSpotifyReturn`, `exportToSpotify`, `SpotifyApiError`, `SpotifyStatus`.
 */
import { useEffect, useState } from "react";
import type { SpotifyStatus } from "@/lib/spotify-session";
import type { PlaylistTrack } from "@/lib/spotify-playlist";
import type { PlaylistExport } from "@/lib/spotify-user";

export type { SpotifyStatus };

let current: Promise<SpotifyStatus | null> | null = null;
const listeners = new Set<(status: SpotifyStatus | null) => void>();

function publish(status: SpotifyStatus | null) {
  current = Promise.resolve(status);
  for (const listener of listeners) listener(status);
}

/** The connection status (null when the server didn't answer); `fresh` asks again and tells every `useSpotifyStatus`. */
export function fetchSpotifyStatus(fresh = false): Promise<SpotifyStatus | null> {
  if (current && !fresh) return current;
  const next = fetch("/api/me/spotify", { cache: "no-store" }).then((res) => (res.ok ? (res.json() as Promise<SpotifyStatus>) : null)).catch(() => null);
  current = next;
  if (fresh) void next.then(publish);
  return next;
}

/** `undefined` while loading, null if the server didn't answer. */
export function useSpotifyStatus(): SpotifyStatus | null | undefined {
  const [status, setStatus] = useState<SpotifyStatus | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const update = (next: SpotifyStatus | null) => live && setStatus(next);
    listeners.add(update);
    void fetchSpotifyStatus().then(update);
    return () => {
      live = false;
      listeners.delete(update);
    };
  }, []);
  return status;
}

/** Where Connect goes; sign-in lands back on `returnTo` (default: this page). */
export function spotifyConnectUrl(returnTo = `${window.location.pathname}${window.location.search}`): string {
  return `/api/auth/spotify?return_to=${encodeURIComponent(returnTo)}`;
}

/** Forgets the connection in this browser. Rejects when the server didn't (the status is refreshed either way). */
export async function disconnectSpotify(): Promise<void> {
  const res = await fetch("/api/me/spotify", { method: "DELETE" }).catch(() => null);
  if (!res?.ok) {
    await fetchSpotifyStatus(true);
    throw new Error(`Spotify disconnect failed (${res?.status ?? "network"})`);
  }
  publish((await res.json()) as SpotifyStatus);
}

export type SpotifyReturn = "connected" | "denied" | "state" | "not_allowlisted" | "failed";

const RETURNS: Record<SpotifyReturn, { title: string; description?: string; variant?: "destructive" }> = {
  connected: { title: "Spotify connected" },
  denied: { title: "Spotify not connected", description: "You didn’t allow MixInKey on Spotify." },
  state: { title: "Spotify not connected", description: "That sign-in expired or came from another tab. Try Connect again.", variant: "destructive" },
  not_allowlisted: {
    title: "Spotify refused this account",
    description: "MixInKey’s Spotify app is on the Personal tier: only its owner and up to 5 allow-listed accounts can connect.",
    variant: "destructive",
  },
  failed: { title: "Spotify sign-in failed", description: "Spotify didn’t answer. Try again in a moment.", variant: "destructive" },
};

/** Reads (and removes from the address bar) what a sign-in redirect came back with, and the toast that explains it. */
export function takeSpotifyReturn(): { outcome: SpotifyReturn; toast: (typeof RETURNS)[SpotifyReturn] } | null {
  const url = new URL(window.location.href);
  const outcome = url.searchParams.get("spotify") as SpotifyReturn | null;
  if (!outcome || !(outcome in RETURNS)) return null;
  url.searchParams.delete("spotify");
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  return { outcome, toast: RETURNS[outcome] };
}

export class SpotifyApiError extends Error {
  constructor(
    message: string,
    readonly code: string | undefined
  ) {
    super(message);
  }
}

export async function exportToSpotify(body: { name: string; description: string; tracks: PlaylistTrack[] }): Promise<PlaylistExport> {
  const res = await fetch("/api/me/spotify/playlist", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as PlaylistExport & { error?: string; code?: string };
  if (!res.ok) {
    if (data.code === "expired" || data.code === "not_connected") void fetchSpotifyStatus(true);
    throw new SpotifyApiError(data.error ?? `Spotify export failed (${res.status})`, data.code);
  }
  return data;
}
