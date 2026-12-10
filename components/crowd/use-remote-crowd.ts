"use client";

/**
 * The DJ screen's side of a crowd screen on another device (React): a
 * read-only crowd link (`POST/DELETE /api/perform/sessions/<id>/crowd-token`)
 * and the crowd's view published to the server (`PUT …/crowd`) on every
 * change and every `REMOTE_HEARTBEAT_MS`, its answer counting the screens
 * that polled lately. With Supabase Realtime (when the server says so) each
 * publish also nudges the screens to fetch at once, and presence counts them.
 *
 * Sharing survives a reload: it is remembered per session in this browser
 * and picked up again (the server hands back the same live link).
 *
 * Key exports: `useRemoteCrowd`, `RemoteCrowd`, `RemoteStatus`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { REMOTE_HEARTBEAT_MS, type CrowdState } from "@/lib/crowd/protocol";
import { openCrowdRealtime, type CrowdRealtime } from "@/lib/crowd/realtime";
import { visitorFetch } from "@/lib/visitor-id";

export type RemoteStatus = "off" | "starting" | "live" | "needs-migration" | "unavailable" | "error";

interface Remote {
  status: RemoteStatus;
  token: string | null;
  realtime: boolean;
  /** Screens that polled lately (server) or are present (Realtime), whichever is more. */
  screens: number;
  error: string | null;
}

const OFF: Remote = { status: "off", token: null, realtime: false, screens: 0, error: null };
const SHARE_KEY = (sessionId: string) => `mixinkey:crowd-share:${sessionId}`;

const json = (body: unknown) => ({ headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export function useRemoteCrowd({ sessionId, ready, snapshot, changeKey }: { sessionId: string; ready: boolean; snapshot: () => CrowdState; changeKey: unknown }) {
  const [remote, setRemote] = useState<Remote>(OFF);
  const [present, setPresent] = useState(0);
  const realtime = useRef<CrowdRealtime | null>(null);
  const id = useMemo(() => crypto.randomUUID(), []);
  const base = `/api/perform/sessions/${sessionId}`;

  const share = useCallback(
    async (rotate = false) => {
      setRemote((r) => ({ ...r, status: r.token ? r.status : "starting", error: null }));
      const res = await visitorFetch(`${base}/crowd-token`, { method: "POST", ...json({ rotate }) }).catch(() => null);
      const body = (await res?.json().catch(() => null)) as { token?: string; realtime?: boolean; code?: string; error?: string } | null;
      if (res?.ok && body?.token) {
        try {
          localStorage.setItem(SHARE_KEY(sessionId), "1");
        } catch {
          // Storage blocked: sharing just won't resume after a reload.
        }
        return setRemote({ status: "live", token: body.token, realtime: body.realtime === true, screens: 0, error: null });
      }
      const status: RemoteStatus = body?.code === "needs_migration" ? "needs-migration" : res?.status === 404 ? "unavailable" : "error";
      setRemote({ ...OFF, status, error: body?.error ?? "Couldn't reach MixInKey." });
    },
    [base, sessionId]
  );

  const stop = useCallback(async () => {
    try {
      localStorage.removeItem(SHARE_KEY(sessionId));
    } catch {
      // Nothing remembered.
    }
    setRemote(OFF);
    await visitorFetch(`${base}/crowd-token`, { method: "DELETE" }).catch(() => null);
  }, [base, sessionId]);

  // Pick sharing up again after a reload, once the session is on the server.
  useEffect(() => {
    let remembered = false;
    try {
      remembered = localStorage.getItem(SHARE_KEY(sessionId)) === "1";
    } catch {
      // Storage blocked.
    }
    if (!ready || !remembered || remote.status !== "off") return;
    const resume = window.setTimeout(() => void share(), 0);
    return () => window.clearTimeout(resume);
  }, [ready, sessionId, remote.status, share]);

  const snapshotRef = useRef(snapshot);
  useEffect(() => {
    snapshotRef.current = snapshot;
  });

  const publish = useCallback(async () => {
    const res = await visitorFetch(`${base}/crowd`, { method: "PUT", ...json({ state: snapshotRef.current() }) }).catch(() => null);
    if (!res?.ok) return setRemote((r) => (r.token ? { ...r, error: "Couldn't update the crowd link; retrying." } : r));
    const { screens } = (await res.json().catch(() => ({ screens: 0 }))) as { screens?: number };
    setRemote((r) => (r.token ? { ...r, screens: screens ?? 0, error: null } : r));
    realtime.current?.nudge();
  }, [base]);

  const { token, realtime: useRealtime } = remote;
  useEffect(() => {
    if (!token) return;
    realtime.current = useRealtime ? openCrowdRealtime(token, { role: "dj", id, onScreens: setPresent }) : null;
    const beat = window.setInterval(() => void publish(), REMOTE_HEARTBEAT_MS);
    return () => {
      window.clearInterval(beat);
      realtime.current?.close();
      realtime.current = null;
    };
  }, [token, useRealtime, id, publish]);

  // Every change the crowd can see goes up at once (and the first publish when sharing starts).
  useEffect(() => {
    if (token) void publish();
  }, [token, publish, changeKey]);

  return { ...remote, screens: Math.max(remote.screens, present), share, stop };
}

export type RemoteCrowd = ReturnType<typeof useRemoteCrowd>;
