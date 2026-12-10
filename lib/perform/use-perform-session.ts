"use client";

/**
 * One set at the decks (React): the set state (`lib/perform/state.ts`), its
 * perform log (`use-perform-log.ts`) and the phases 10–18 track's controller
 * sync (`useControllerSync` from `lib/midi/`), kept in step.
 *
 * - Every step (`act`) goes through the pure reducer; its events go to the
 *   log, and the session is created with the plan (the running order as it
 *   stood) when the set starts.
 * - The controller follows the running order: its now-playing changes
 *   (controller inference, or the Live sync panel's own Back/Next) become
 *   `go_to` steps, its deck events are logged (`controllerLogEvent`), and
 *   after our own steps its now playing is set to ours (`setNow`), so the
 *   next LOAD puts the right track on a deck. When the running order changes,
 *   the decks' set positions move with their tracks (`remap`).
 * - The live state is kept in this browser per set (`LIVE_KEY`), so a reload
 *   or a crash in the booth carries on where the set was. Ending the set
 *   clears it; `restart` begins a fresh session.
 *
 * Used by the `/perform` launcher (`components/perform-launcher/`), which
 * hosts both its own view and full-screen Perform mode on the same session.
 * Key exports: `usePerformSession`, `PerformSessionApi`, `PerformSetInfo`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PerformEvent } from "@/lib/midi/sync";
import { useControllerSync } from "@/lib/midi/use-controller-sync";
import { controllerLogEvent, snapshotTrack } from "@/lib/perform/model";
import { initialPerformState, perform, playingIndex, type PerformAction, type PerformState } from "@/lib/perform/state";
import { recordPerformLog as record, usePerformLog } from "@/lib/perform/use-perform-log";
import type { SetlistTrack } from "@/lib/setlist";

export interface PerformSetInfo {
  /** Identity of the pick (`performPickKey`), for resuming. */
  key: string;
  tracks: SetlistTrack[];
  gigId: string | null;
  setlistId: string | null;
}

interface Live {
  sessionId: string;
  state: PerformState;
}

const LIVE_KEY = (key: string) => `mixinkey:perform-live:${key}`;

const newId = () => crypto.randomUUID();

function fresh(tracks: readonly SetlistTrack[]): Live {
  return { sessionId: newId(), state: initialPerformState(tracks) };
}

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
    // Storage blocked: the set just won't survive a reload.
  }
}

export function usePerformSession(set: PerformSetInfo) {
  const [live, setLive] = useState<Live>(() => restore(set.key) ?? fresh(set.tracks));
  const liveRef = useRef(live);
  const setRef = useRef(set);
  useEffect(() => {
    setRef.current = set;
  });
  const log = usePerformLog();

  const commit = useCallback((next: Live) => {
    liveRef.current = next;
    setLive(next);
    keep(setRef.current.key, next);
  }, []);

  const apply = useCallback(
    (action: PerformAction, ctx: { source?: "manual" | "controller"; deck?: number | null; confidence?: number | null } = {}) => {
      const current = liveRef.current;
      const { state, events } = perform(current.state, action, { at: Date.now(), newId, ...ctx });
      if (state === current.state) return false;
      commit({ ...current, state });
      const { gigId, setlistId } = setRef.current;
      const started = events.find((e) => e.type === "session_started");
      const ended = events.find((e) => e.type === "session_ended");
      record(current.sessionId, {
        create: started
          ? {
              id: current.sessionId,
              gig_id: gigId,
              setlist_id: setlistId,
              mode: "perform",
              plan: current.state.order.map(snapshotTrack),
              settings: {},
              started_at: new Date(started.at).toISOString(),
            }
          : null,
        events,
        end: ended ? { ended_at: new Date(ended.at).toISOString() } : null,
      });
      return true;
    },
    [commit]
  );

  const onControllerEvent = useCallback(
    (event: PerformEvent) => {
      const { state, sessionId } = liveRef.current;
      if (event.type === "now_playing_changed") {
        if (event.position != null && event.position !== playingIndex(state)) {
          apply({ type: "go_to", position: event.position }, { source: event.source, deck: event.deck, confidence: event.confidence });
        }
        return;
      }
      // Deck events are logged while the set runs; before it starts there is no session yet.
      if (state.starts.length === 0 || state.endedAt != null) return;
      const entry = controllerLogEvent(event, { id: newId(), track: (p) => (state.order[p] ? snapshotTrack(state.order[p]) : null) });
      if (entry) record(sessionId, { events: [entry] });
    },
    [apply]
  );

  const { order } = live.state;
  const liveSet = useMemo(() => ({ length: order.length, durationAt: (p: number) => order[p]?.duration_ms || null }), [order]);
  const controller = useControllerSync(liveSet, onControllerEvent);
  const playing = playingIndex(live.state);
  const { now: controllerNow, setNow, reset: resetController, remap } = controller;
  // The controller knows the decks by set position: when the running order changes (Play next, Swap, Skip, an off-plan pick, a request), they move with their tracks.
  const keysRef = useRef(order.map((t) => t.key));
  useEffect(() => {
    const before = keysRef.current;
    keysRef.current = order.map((t) => t.key);
    const at = new Map(keysRef.current.map((key, i) => [key, i]));
    remap((position) => at.get(before[position]) ?? null);
  }, [order, remap]);
  useEffect(() => {
    if (playing != null && live.state.endedAt == null && controllerNow !== playing) setNow(playing);
  }, [playing, controllerNow, setNow, live.state.endedAt]);

  const act = useCallback((action: PerformAction) => apply(action), [apply]);
  // A restart starts the set again, controller included: its old deck positions would send the next LOAD past track 1.
  const restart = useCallback(() => {
    commit(fresh(setRef.current.tracks));
    resetController();
  }, [commit, resetController]);

  return { state: live.state, sessionId: live.sessionId, act, restart, controller, log };
}

export type PerformSessionApi = ReturnType<typeof usePerformSession>;
