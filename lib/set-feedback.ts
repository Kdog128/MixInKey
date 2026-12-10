"use client";

/**
 * 🔥 / 🧊 on the Set Planner's tracks — "more like this" / "less like this"
 * (Product Spec Stage 3) — remembered per browser in localStorage
 * (`mixinkey:set-feedback`: Spotify id → `"fire"` | `"ice"`).
 *
 * This store is what the planner shows, for every set. When the working set
 * belongs to a gig (`getSetlistGig()` in `lib/setlist.ts`) and the track is in
 * that gig's pool, the planner also sends the reaction to the gig's reaction
 * API (`POST /api/gigs/[id]/pool/[trackId]/react`, Phase 2): 🔥 keeps the
 * track and refills the bench with more like it; 🧊 takes it out of the pool,
 * brings in a replacement and steers research away from it. Either way the
 * track stays in the set. Other sets have only this local record, which later
 * Plan features read to weigh suggestions (🔥 artists up, 🧊 tracks out).
 * When each reaction was made is kept alongside (`mixinkey:set-feedback-at`),
 * so What's Next can let a newer reaction from another device win. Undoing a
 * failed change (`holdSetFeedback`) puts back the old time too, so it doesn't
 * count as a new reaction.
 *
 * Key exports: `SetReaction`, `SET_FEEDBACK_KEY`, `SET_FEEDBACK_AT_KEY`,
 * `parseSetFeedback`, `readSetFeedback`, `readSetFeedbackTimes`,
 * `writeSetFeedback`, `holdSetFeedback`, `useSetFeedback`.
 */
import { useSyncExternalStore } from "react";

export type SetReaction = "fire" | "ice";
export type SetFeedback = Readonly<Record<string, SetReaction>>;

export const SET_FEEDBACK_KEY = "mixinkey:set-feedback";
/** Spotify id → when its reaction was made (ISO). Reactions from before this was kept have none. */
export const SET_FEEDBACK_AT_KEY = "mixinkey:set-feedback-at";

const EMPTY: SetFeedback = Object.freeze({});
const listeners = new Set<() => void>();
let cache: { raw: string | null; value: SetFeedback } = { raw: null, value: EMPTY };

/** The stored JSON as a feedback map; anything unreadable or unknown is dropped. */
export function parseSetFeedback(raw: string | null): SetFeedback {
  if (!raw) return EMPTY;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return EMPTY;
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, SetReaction] => entry[1] === "fire" || entry[1] === "ice")
    );
  } catch {
    return EMPTY;
  }
}

/** The current map (the same object until it changes, as `useSyncExternalStore` needs). */
export function readSetFeedback(): SetFeedback {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(SET_FEEDBACK_KEY);
  } catch {
    // Storage blocked: no feedback.
  }
  if (raw !== cache.raw) cache = { raw, value: parseSetFeedback(raw) };
  return cache.value;
}

/** When each reaction was made, where it's known: Spotify id → ISO time. */
export function readSetFeedbackTimes(): Readonly<Record<string, string>> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(SET_FEEDBACK_AT_KEY) ?? "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  } catch {
    return {};
  }
}

/** Sets (or with null, clears) one track's reaction, made `at` (now by default; null: not known). */
export function writeSetFeedback(spotifyId: string, reaction: SetReaction | null, at: string | null = new Date().toISOString()): SetFeedback {
  const next: Record<string, SetReaction> = { ...readSetFeedback() };
  const times: Record<string, string> = { ...readSetFeedbackTimes() };
  // Out and back in, so the newest reaction is last (What's Next keeps the newest when there are too many to send).
  delete next[spotifyId];
  if (reaction) next[spotifyId] = reaction;
  if (reaction && at) times[spotifyId] = at;
  else delete times[spotifyId];
  try {
    localStorage.setItem(SET_FEEDBACK_KEY, JSON.stringify(next));
    localStorage.setItem(SET_FEEDBACK_AT_KEY, JSON.stringify(times));
  } catch {
    // Storage blocked: the reaction still reached the gig's API, if any.
  }
  for (const listener of listeners) listener();
  return readSetFeedback();
}

/** A way to put one track's reaction and its time back exactly as they are now, e.g. when a change fails. */
export function holdSetFeedback(spotifyId: string): () => void {
  const reaction = readSetFeedback()[spotifyId] ?? null;
  const at = readSetFeedbackTimes()[spotifyId] ?? null;
  return () => void writeSetFeedback(spotifyId, reaction, at);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === SET_FEEDBACK_KEY || event.key === null) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** The feedback map, live across components and tabs. */
export function useSetFeedback(): SetFeedback {
  return useSyncExternalStore(subscribe, readSetFeedback, () => EMPTY);
}
