/**
 * The never-play / always-play lists in the browser: one shared copy per
 * page (loaded once from `GET /api/graveyard`, then kept from each change's
 * answer), so every track card on the page shows the same marks. Marks go
 * through `PUT /api/graveyard` and a toast says what changed.
 *
 * `markInput` turns the track shapes our cards hold (Dig tracks, set rows,
 * perform snapshots) into the route's track body.
 *
 * The graveyard page reads `GET /api/graveyard/archive` (`fetchArchive`)
 * and brings tracks back through `POST` (`bringBack`: thaw a Dig 🧊, or add
 * the track to an upcoming gig's pool).
 *
 * Changes are queued and applied in order, and a reload never overwrites a
 * newer change's answer (see `writes`).
 *
 * Used by `components/graveyard/`. Key exports: `useGraveyard`, `setMark`,
 * `markInput`, `MarkInput`, `refreshGraveyard`, `graveyardSnapshot`,
 * `fetchArchive`, `bringBack`.
 */
"use client";

import { useEffect, useSyncExternalStore } from "react";
import { toast } from "@/components/ui/toast";
import type { GraveTrack, GraveyardArchive } from "@/lib/graveyard/archive";
import { emptyGraveyard, graveyardIndex, LIST_COPY, type GraveyardIndex, type GraveyardLists, type MarkContext, type TrackList } from "@/lib/graveyard/model";
import { visitorFetch } from "@/lib/visitor-id";

/** The track body `PUT /api/graveyard` takes (and stores, to draw the graveyard). */
export interface MarkInput {
  spotify_id: string | null;
  title: string;
  artist: string;
  mix?: string | null;
  bpm?: number | null;
  camelot?: string | null;
  artwork_url?: string | null;
  preview_url?: string | null;
  duration_ms?: number | null;
}

/** Any card track: Dig's (`title`, `artwork_url`, `camelot`) or a set row / perform snapshot (`name`, `image`, `camelot_label`). */
type CardTrack = { spotify_id?: string | null; artist: string; bpm?: number | null; duration_ms?: number | null } & (
  | { title: string; mix?: string | null; artwork_url?: string | null; camelot?: string | null; preview_url?: string | null }
  | { name: string; image?: string | null; camelot_label?: string | null }
);

export function markInput(track: CardTrack): MarkInput {
  const base = { spotify_id: track.spotify_id || null, artist: track.artist, bpm: track.bpm ?? null, duration_ms: track.duration_ms ?? null };
  return "title" in track
    ? { ...base, title: track.title, mix: track.mix ?? null, artwork_url: track.artwork_url ?? null, camelot: track.camelot ?? null, preview_url: track.preview_url ?? null }
    : { ...base, title: track.name, artwork_url: track.image ?? null, camelot: track.camelot_label ?? null };
}

interface State {
  lists: GraveyardLists;
  index: GraveyardIndex;
  loaded: boolean;
  /** Track keys with a change on the way. */
  busy: ReadonlySet<string>;
}

const initial = emptyGraveyard();
let state: State = { lists: initial, index: graveyardIndex(initial), loaded: false, busy: new Set() };
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function update(next: Partial<State>) {
  state = { ...state, ...next, ...(next.lists && { index: graveyardIndex(next.lists) }) };
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/**
 * Changes run one at a time, in the order they were made, and each applies
 * the lists the server answered with; `applied` counts them. A reload only
 * applies when no change landed while it was in flight, so neither an older
 * change's answer nor a slow reload can put back lists a newer change
 * replaced.
 */
let writes: Promise<unknown> = Promise.resolve();
let applied = 0;

/** (Re)loads the lists; quietly keeps the current ones when the API can't answer (no database yet). */
export function refreshGraveyard(): Promise<void> {
  const startedAt = applied;
  loading = visitorFetch("/api/graveyard")
    .then(async (res) => {
      const lists = res.ok ? ((await res.json()) as GraveyardLists) : null;
      update(lists && applied === startedAt ? { lists, loaded: true } : { loaded: true });
    })
    .catch(() => update({ loaded: true }));
  return loading;
}

const busyKey = (track: MarkInput) => track.spotify_id ?? `${track.artist}|${track.title}`;

/** Changes on the way per track key: a track is busy until its last one lands. */
const pending = new Map<string, number>();

function count(key: string, delta: 1 | -1) {
  const count = (pending.get(key) ?? 0) + delta;
  if (count > 0) pending.set(key, count);
  else pending.delete(key);
  update({ busy: new Set(pending.keys()) });
}

/** Puts `track` on `list` (off the other) or clears it (`null`), then toasts what changed. */
export function setMark(track: MarkInput, list: TrackList | null, context: MarkContext): Promise<boolean> {
  const key = busyKey(track);
  count(key, 1);
  const run = writes.then(() => putMark(track, list, context, key));
  writes = run.catch(() => undefined);
  return run;
}

async function putMark(track: MarkInput, list: TrackList | null, context: MarkContext, key: string): Promise<boolean> {
  const previous = state.index.listOf(track);
  try {
    const res = await visitorFetch("/api/graveyard", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ track, list, context }),
    });
    const data = (await res.json().catch(() => ({}))) as GraveyardLists & { error?: string; code?: string };
    if (!res.ok) {
      const description = data.code === "needs_migration" ? "Track lists need the database update on this site." : data.error;
      toast({ title: "Couldn’t change the list", description, variant: "destructive" });
      return false;
    }
    applied++;
    update({ lists: { never: data.never, always: data.always }, loaded: true });
    const copy = list ? LIST_COPY[list].added : previous ? LIST_COPY[previous].removed : null;
    if (copy) toast({ title: track.title, description: copy });
    return true;
  } catch {
    toast({ title: "Couldn’t change the list", description: "Check your connection and try again.", variant: "destructive" });
    return false;
  } finally {
    count(key, -1);
  }
}

/** The shared lists as they stand (outside React, and for tests). */
export const graveyardSnapshot = (): Readonly<State> => state;

/** The page's shared lists (loaded on first use), the lookup, and whether a track's change is on the way. */
export function useGraveyard() {
  const current = useSyncExternalStore(subscribe, () => state, () => state);
  useEffect(() => {
    if (!loading) void refreshGraveyard();
  }, []);
  return { ...current, isBusy: (track: MarkInput) => current.busy.has(busyKey(track)) };
}

async function archiveCall<T>(init?: RequestInit): Promise<T> {
  const res = await visitorFetch("/api/graveyard/archive", init);
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!res.ok) throw Object.assign(new Error(data.code === "needs_migration" ? "The graveyard needs the database update on this site." : (data.error ?? `Request failed (${res.status})`)), { code: data.code });
  return data;
}

export const fetchArchive = () => archiveCall<GraveyardArchive>();

export type BringBack = { action: "thaw"; spotify_id: string } | { action: "pool"; gig_id: string; track: GraveTrack };

/** Thaws a Dig 🧊 or adds the track to a gig's pool; answers the counts and the archive after it. */
export const bringBack = (body: BringBack) =>
  archiveCall<{ thawed?: number; added?: number; benched?: number; archive: GraveyardArchive }>({
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
