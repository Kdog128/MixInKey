"use client";

import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { CrowdView } from "@/components/crowd/crowd-screen";
import { crowdLink, INITIAL_CROWD_LINK, parseCrowdState, pollDelay, REMOTE_LOST_MS, SERVER_DJ, type CrowdLink } from "@/lib/crowd/protocol";
import { openCrowdRealtime } from "@/lib/crowd/realtime";

type Gone = "revoked" | "ended" | null;

/**
 * A crowd screen on another device, through a read-only crowd token: polls
 * `GET /api/perform/crowd/<token>` (every 3 s, backing off to 30 s while it
 * fails; every 20 s when Supabase Realtime nudges it on each change), feeds
 * each answer to the same link reducer as the same-device screen (the DJ's
 * heartbeat age sets "connected"), and stops when the link is turned off.
 */
function useTokenLink(token: string): { link: CrowdLink; gone: Gone } {
  const [link, dispatch] = useReducer(crowdLink, INITIAL_CROWD_LINK);
  const [gone, setGone] = useState<Gone>(null);
  const screen = useMemo(() => crypto.randomUUID(), []);
  const linkRef = useRef(link);
  useEffect(() => {
    linkRef.current = link;
  });

  useEffect(() => {
    let stopped = false;
    let timer = 0;
    let failures = 0;
    let realtime: ReturnType<typeof openCrowdRealtime> = null;
    let lastFetch = 0;

    const poll = async () => {
      window.clearTimeout(timer);
      lastFetch = Date.now();
      const res = await fetch(`/api/perform/crowd/${encodeURIComponent(token)}?screen=${screen}`, { cache: "no-store" }).catch(() => null);
      if (stopped) return;
      if (res?.status === 404) {
        setGone("revoked");
        return;
      }
      const body = res?.ok ? ((await res.json().catch(() => null)) as { state?: unknown; age_ms?: number | null; ended?: boolean; realtime?: boolean } | null) : null;
      if (!body) failures++;
      else {
        failures = 0;
        const state = parseCrowdState(body.state);
        const now = Date.now();
        // The DJ screen's heartbeat, in this device's time.
        if (state && body.age_ms != null) dispatch({ type: "message", message: { type: "state", from: "dj", id: SERVER_DJ, at: now, state }, at: now - body.age_ms });
        setGone(body.ended ? "ended" : null);
        if (body.realtime && !realtime) {
          realtime = openCrowdRealtime(token, {
            role: "crowd",
            id: screen,
            // A nudge fetches now (at most twice a second, whoever sends it).
            onChanged: () => Date.now() - lastFetch > 500 && void poll(),
          });
        }
      }
      dispatch({ type: "tick", at: Date.now(), lostMs: REMOTE_LOST_MS });
      timer = window.setTimeout(() => void poll(), pollDelay(failures, { realtime: realtime != null }));
    };
    void poll();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      realtime?.close();
    };
  }, [token, screen]);

  return { link, gone };
}

/** `/crowd/<token>`: the crowd screen for a TV, tablet or phone that isn't the DJ's. */
export function TokenCrowdScreen({ token }: { token: string }) {
  const { link, gone } = useTokenLink(token);
  const statusText = gone === "revoked" ? "This crowd link was turned off. Ask the DJ for the new one." : gone === "ended" ? "The set has ended. Thanks for dancing." : undefined;
  return <CrowdView link={link} statusText={statusText} waitingText="Connecting to the DJ…" />;
}
