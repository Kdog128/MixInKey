"use client";

/**
 * The DJ's side of guest requests (React), for Perform mode and Chill mode:
 * opening the request page (`POST/DELETE /api/perform/sessions/<id>/requests`,
 * a read-only `requests` link guests reach through a QR code), telling
 * guests what's playing (`PUT …/requests` on every change and every
 * `NOW_REFRESH_MS`, so their 🔥/❄️/🙌 land on the right track), polling the
 * queue and the crowd's taps on now playing (`GET …/requests` every
 * `POLL_MS`), and answering a request (`PATCH …/requests/<requestId>`).
 *
 * Requests stay open across a reload: remembered per session in this
 * browser and picked up again once the session is on the server.
 *
 * Key exports: `useGuestRequests`, `GuestRequests`, `RequestsStatus`.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { EMPTY_COUNTS, type GuestRequest, type NowPlaying, type ReactionCounts } from "@/lib/requests/model";
import { visitorFetch } from "@/lib/visitor-id";

export type RequestsStatus = "off" | "starting" | "live" | "needs-migration" | "unavailable" | "error";

const POLL_MS = 3000;
const NOW_REFRESH_MS = 30_000;
const OPEN_KEY = (sessionId: string) => `mixinkey:requests-open:${sessionId}`;

const json = (body: unknown) => ({ headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

function remember(sessionId: string, open: boolean) {
  try {
    if (open) localStorage.setItem(OPEN_KEY(sessionId), "1");
    else localStorage.removeItem(OPEN_KEY(sessionId));
  } catch {
    // Storage blocked: requests just won't reopen after a reload.
  }
}

interface Link {
  status: RequestsStatus;
  token: string | null;
  error: string | null;
}

const OFF: Link = { status: "off", token: null, error: null };

export function useGuestRequests({ sessionId, ready, now }: { sessionId: string; ready: boolean; now: NowPlaying | null }) {
  const [link, setLink] = useState<Link>(OFF);
  const [pending, setPending] = useState<GuestRequest[]>([]);
  const [reactions, setReactions] = useState<ReactionCounts>(EMPTY_COUNTS);
  const base = `/api/perform/sessions/${sessionId}/requests`;
  const { token } = link;

  const open = useCallback(
    async (rotate = false) => {
      setLink((l) => ({ ...l, status: l.token ? l.status : "starting", error: null }));
      const res = await visitorFetch(base, { method: "POST", ...json({ rotate }) }).catch(() => null);
      const body = (await res?.json().catch(() => null)) as { token?: string; code?: string; error?: string } | null;
      if (res?.ok && body?.token) {
        remember(sessionId, true);
        return setLink({ status: "live", token: body.token, error: null });
      }
      const status: RequestsStatus = body?.code === "needs_migration" ? "needs-migration" : res?.status === 404 ? "unavailable" : "error";
      setLink({ ...OFF, status, error: body?.error ?? "Couldn't reach MixInKey." });
    },
    [base, sessionId]
  );

  const close = useCallback(async () => {
    remember(sessionId, false);
    setLink(OFF);
    setPending([]);
    await visitorFetch(base, { method: "DELETE" }).catch(() => null);
  }, [base, sessionId]);

  // Pick requests up again after a reload, once the session is on the server.
  useEffect(() => {
    let remembered = false;
    try {
      remembered = localStorage.getItem(OPEN_KEY(sessionId)) === "1";
    } catch {
      // Storage blocked.
    }
    if (!ready || !remembered || link.status !== "off") return;
    const resume = window.setTimeout(() => void open(), 0);
    return () => window.clearTimeout(resume);
  }, [ready, sessionId, link.status, open]);

  // What guests see playing: on every change, and now and then in case another write (the crowd link) raced it.
  const nowKey = now ? `${now.position}|${now.track.spotify_id}|${now.show}` : "none";
  const nowRef = useRef(now);
  useEffect(() => {
    nowRef.current = now;
  });
  useEffect(() => {
    if (!token) return;
    const publish = () => void visitorFetch(base, { method: "PUT", ...json({ now: nowRef.current }) }).catch(() => null);
    publish();
    const id = window.setInterval(publish, NOW_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [token, base, nowKey]);

  const position = now?.position ?? null;
  useEffect(() => {
    if (!token) return;
    let live = true;
    const poll = async () => {
      const res = await visitorFetch(base).catch(() => null);
      const body = (await res?.json().catch(() => null)) as { pending?: GuestRequest[]; reactions?: ReactionCounts; position?: number | null } | null;
      if (!live || !res?.ok || !body) return;
      setPending(body.pending ?? []);
      // Taps for a track that's no longer playing (the PUT hasn't landed yet) don't belong on the meter.
      setReactions(body.position === position && body.reactions ? body.reactions : EMPTY_COUNTS);
    };
    void poll();
    const id = window.setInterval(() => void poll(), POLL_MS);
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, [token, base, position]);

  const decide = useCallback(
    async (id: string, status: "accepted" | "dismissed", score: number | null = null) => {
      setPending((list) => list.filter((r) => r.id !== id));
      await visitorFetch(`${base}/${id}`, { method: "PATCH", ...json({ status, score }) }).catch(() => null);
    },
    [base]
  );

  const url = token && typeof window !== "undefined" ? `${window.location.origin}/request/${token}` : null;
  return { ...link, url, pending, reactions, open, close, decide };
}

export type GuestRequests = ReturnType<typeof useGuestRequests>;
