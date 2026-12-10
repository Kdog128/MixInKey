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
 * and picked up again (the server hands back the same live link). Stop
 * sharing forgets the link only once the server confirms it's revoked
 * (`lib/share-link.ts`); a restarted set (a new session) turns the old
 * session's link off.
 *
 * Key exports: `useRemoteCrowd`, `RemoteCrowd`, `RemoteStatus`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { REMOTE_HEARTBEAT_MS, type CrowdState } from "@/lib/crowd/protocol";
import { openCrowdRealtime, type CrowdRealtime } from "@/lib/crowd/realtime";
import { afterTurnOff, linkQueue, linksToTurnOff, replaceLink, screensShown, shownError, supersededLink, turnOffShareLink } from "@/lib/share-link";
import { visitorFetch } from "@/lib/visitor-id";

export type RemoteStatus = "off" | "starting" | "live" | "needs-migration" | "unavailable" | "error";

interface Remote {
  status: RemoteStatus;
  token: string | null;
  /** The session the token belongs to. */
  session: string | null;
  realtime: boolean;
  /** Screens that polled lately (server) or are present (Realtime), whichever is more. */
  screens: number;
  error: string | null;
  /** Sessions whose link a turn-off failed to stop (they still work): retried by Stop sharing, shown until confirmed off. */
  failedOff: string[];
}

const OFF: Remote = { status: "off", token: null, session: null, realtime: false, screens: 0, error: null, failedOff: [] };
const SHARE_KEY = (sessionId: string) => `mixinkey:crowd-share:${sessionId}`;
const tokenUrl = (sessionId: string) => `/api/perform/sessions/${sessionId}/crowd-token`;

function forget(sessionId: string) {
  try {
    localStorage.removeItem(SHARE_KEY(sessionId));
  } catch {
    // Nothing remembered.
  }
}

const json = (body: unknown) => ({ headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export function useRemoteCrowd({ sessionId, ready, snapshot, changeKey }: { sessionId: string; ready: boolean; snapshot: () => CrowdState; changeKey: unknown }) {
  const [remote, setRemote] = useState<Remote>(OFF);
  const [present, setPresent] = useState(0);
  const realtime = useRef<CrowdRealtime | null>(null);
  const id = useMemo(() => crypto.randomUUID(), []);
  const base = `/api/perform/sessions/${sessionId}`;
  // Share, new link and stop run one at a time, so a slow answer can't undo a newer change on screen.
  const [queue] = useState(linkQueue);

  const share = useCallback(
    (rotate = false) =>
      queue(async () => {
        setRemote((r) => ({ ...r, status: r.token ? r.status : "starting", error: null }));
        const res = await visitorFetch(`${base}/crowd-token`, { method: "POST", ...json({ rotate }) }).catch(() => null);
        const body = (await res?.json().catch(() => null)) as { token?: string; realtime?: boolean; code?: string; error?: string } | null;
        if (res?.ok && body?.token) {
          try {
            localStorage.setItem(SHARE_KEY(sessionId), "1");
          } catch {
            // Storage blocked: sharing just won't resume after a reload.
          }
          const token = body.token;
          return setRemote((r) => replaceLink(r, { ...OFF, status: "live", token, session: sessionId, realtime: body.realtime === true }));
        }
        const status: RemoteStatus = body?.code === "needs_migration" ? "needs-migration" : res?.status === 404 ? "unavailable" : "error";
        setRemote((r) => replaceLink(r, { ...OFF, status, error: body?.error ?? "Couldn't reach MixInKey." }));
      }),
    [base, sessionId, queue]
  );

  /** Revokes `owner`'s crowd link; the screen forgets it only once the server confirms. */
  const turnOff = useCallback(
    (owner: string) =>
      queue(() =>
        turnOffShareLink(() => visitorFetch(tokenUrl(owner), { method: "DELETE" }), {
          onRevoked: () => {
            forget(owner);
            setRemote((r) => afterTurnOff(r, owner, true, OFF));
          },
          onFailed: () => setRemote((r) => afterTurnOff(r, owner, false, OFF)),
        })
      ),
    [queue]
  );

  const owner = remote.session;
  // Every link still known to work (the live one and each an earlier turn-off failed to stop), and this session's, which a queued New link may be making.
  const stop = useCallback(() => Promise.all(linksToTurnOff(remote, sessionId).map(turnOff)), [turnOff, remote, sessionId]);

  // A restarted set is a new session: the old session's link would keep showing the ended set.
  useEffect(() => {
    const stale = supersededLink(owner, sessionId);
    if (stale) void turnOff(stale);
  }, [owner, sessionId, turnOff]);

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
      // That channel's viewers aren't watching this link any more (sharing stopped or the link changed).
      setPresent(0);
    };
  }, [token, useRealtime, id, publish]);

  // Every change the crowd can see goes up at once (and the first publish when sharing starts).
  useEffect(() => {
    if (token) void publish();
  }, [token, publish, changeKey]);

  return { ...remote, error: shownError(remote), screens: screensShown(remote, present), share, stop };
}

export type RemoteCrowd = ReturnType<typeof useRemoteCrowd>;
