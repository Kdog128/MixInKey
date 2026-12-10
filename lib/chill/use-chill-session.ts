"use client";

/**
 * One Chill session (React): the queue (`lib/perform/state.ts`'s running
 * order — played, now playing, queued) and its perform log as a session with
 * `mode: "chill"` (`recordPerformLog`, the same outbox as Perform mode).
 *
 * - `act(action, source)` runs one step: `next` (the Play button starts the
 *   session; a preview ending moves on with source `auto`), `skip`,
 *   `off_plan` ("Play next" on a fit), `request` (an accepted guest
 *   request), `end`.
 * - `run(step)` applies a multi-step pure result (`refill`'s rolling
 *   recommendations, logged `queued`).
 * - The live queue is kept in this browser per set (`LIVE_KEY`), so a reload
 *   carries on; ending clears it and `restart` begins a fresh session.
 *
 * Used by Chill mode (`components/chill-mode/`). Key exports:
 * `useChillSession`, `ChillSession`.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { snapshotTrack, type PerformSource } from "@/lib/perform/model";
import { initialPerformState, perform, type PerformAction, type PerformState, type StepContext, type StepResult } from "@/lib/perform/state";
import { recordPerformLog, usePerformLog } from "@/lib/perform/use-perform-log";
import type { SetlistTrack } from "@/lib/setlist";

interface Live {
  sessionId: string;
  state: PerformState;
}

const LIVE_KEY = (key: string) => `mixinkey:chill-live:${key}`;
const newId = () => crypto.randomUUID();
const fresh = (tracks: readonly SetlistTrack[]): Live => ({ sessionId: newId(), state: initialPerformState(tracks) });

function restore(key: string): Live | null {
  if (typeof window === "undefined") return null;
  try {
    const parsed = JSON.parse(localStorage.getItem(LIVE_KEY(key)) ?? "null") as Live | null;
    const ok = parsed && typeof parsed.sessionId === "string" && Array.isArray(parsed.state?.order) && Array.isArray(parsed.state?.starts);
    return ok && parsed.state.endedAt == null ? parsed : null;
  } catch {
    return null;
  }
}

function keep(key: string, live: Live) {
  try {
    if (live.state.starts.length > 0 && live.state.endedAt == null) localStorage.setItem(LIVE_KEY(key), JSON.stringify(live));
    else localStorage.removeItem(LIVE_KEY(key));
  } catch {
    // Storage blocked: the queue just won't survive a reload.
  }
}

export function useChillSession(set: { key: string; tracks: SetlistTrack[]; gigId: string | null; setlistId: string | null }) {
  const [live, setLive] = useState<Live>(() => restore(set.key) ?? fresh(set.tracks));
  const liveRef = useRef(live);
  const setRef = useRef(set);
  useEffect(() => {
    setRef.current = set;
  });
  const log = usePerformLog();

  const run = useCallback((step: (state: PerformState, ctx: StepContext) => StepResult, source: PerformSource = "manual") => {
    const current = liveRef.current;
    const { state, events } = step(current.state, { at: Date.now(), newId, source });
    if (state === current.state) return false;
    const next = { ...current, state };
    liveRef.current = next;
    setLive(next);
    keep(setRef.current.key, next);
    const started = events.find((e) => e.type === "session_started");
    const ended = events.find((e) => e.type === "session_ended");
    const { gigId, setlistId } = setRef.current;
    recordPerformLog(current.sessionId, {
      create: started
        ? { id: current.sessionId, gig_id: gigId, setlist_id: setlistId, mode: "chill", plan: current.state.order.map(snapshotTrack), settings: {}, started_at: new Date(started.at).toISOString() }
        : null,
      events,
      end: ended ? { ended_at: new Date(ended.at).toISOString() } : null,
    });
    return true;
  }, []);

  const act = useCallback((action: PerformAction, source: PerformSource = "manual") => run((state, ctx) => perform(state, action, ctx), source), [run]);

  const restart = useCallback(() => {
    const next = fresh(setRef.current.tracks);
    liveRef.current = next;
    setLive(next);
    keep(setRef.current.key, next);
  }, []);

  return { state: live.state, sessionId: live.sessionId, act, run, restart, log };
}

export type ChillSession = ReturnType<typeof useChillSession>;
