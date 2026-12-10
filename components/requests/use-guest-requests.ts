"use client";

/**
 * The DJ's side of guest requests (React), for Perform mode and Chill mode:
 * opening the request page (`POST/DELETE /api/perform/sessions/<id>/requests`,
 * a read-only `requests` link guests reach through a QR code), telling
 * guests what's playing (`PUT …/requests` on every change and every
 * `NOW_REFRESH_MS`, so their 🔥/❄️/🙌 land on the right track), polling the
 * queue and the crowd's taps on now playing (`GET …/requests` every
 * `POLL_MS`, with the server's clock so request ages hold on a device whose
 * clock is off: `skewMs`), and answering a request (`PATCH …/requests/<requestId>`;
 * an accepted request is marked played once it plays: `playingRequest`).
 *
 * Requests stay open across a reload: remembered per session in this
 * browser and picked up again once the session is on the server. Closing
 * forgets the link only once the server confirms it's revoked
 * (`lib/share-link.ts`). A restarted set is a new session with its own
 * link: requests that were open reopen for it once it's on the server.
 *
 * Key exports: `useGuestRequests`, `GuestRequests`, `RequestsStatus`.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { EMPTY_COUNTS, type GuestRequest, type NowPlaying, type ReactionCounts } from "@/lib/requests/model";
import { linkQueue, turnOffShareLink } from "@/lib/share-link";
import { visitorFetch } from "@/lib/visitor-id";

export type RequestsStatus = "off" | "starting" | "live" | "needs-migration" | "unavailable" | "error";

const POLL_MS = 3000;
const NOW_REFRESH_MS = 30_000;
const PLAYED_RETRY_MS = 5_000;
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
  /** The session the link is for. */
  session: string;
  /** Requests were open before the set restarted: open them for this session once it's on the server. */
  reopen: boolean;
}

const off = (session: string, reopen = false): Link => ({ status: "off", token: null, error: null, session, reopen });

export function useGuestRequests({ sessionId, ready, now, playingRequest = null }: { sessionId: string; ready: boolean; now: NowPlaying | null; playingRequest?: string | null }) {
  const [link, setLink] = useState(() => off(sessionId));
  const [pending, setPending] = useState<GuestRequest[]>([]);
  const [reactions, setReactions] = useState<ReactionCounts>(EMPTY_COUNTS);
  /** The server's clock minus this device's (request ages are server times). */
  const [skewMs, setSkewMs] = useState(0);
  // A restarted set is a new session: the old link would send guests to the ended set, and its queue and taps aren't this set's.
  if (link.session !== sessionId) {
    setLink(off(sessionId, link.status === "live" || link.status === "starting"));
    setPending([]);
    setReactions(EMPTY_COUNTS);
    setSkewMs(0);
  }
  const base = `/api/perform/sessions/${sessionId}/requests`;
  const { status, token, error } = link;
  // Open, new link and close run one at a time, so a slow answer can't undo a newer change on screen.
  const [queue] = useState(linkQueue);
  // An answer that lands after a restart is for the old session's link: it's dropped.
  const update = useCallback((change: (l: Link) => Link) => setLink((l) => (l.session === sessionId ? change(l) : l)), [sessionId]);

  const open = useCallback(
    (rotate = false) =>
      queue(async () => {
        update((l) => ({ ...l, status: l.token ? l.status : "starting", error: null, reopen: false }));
        const res = await visitorFetch(base, { method: "POST", ...json({ rotate }) }).catch(() => null);
        const body = (await res?.json().catch(() => null)) as { token?: string; code?: string; error?: string } | null;
        if (res?.ok && body?.token) {
          const token = body.token;
          remember(sessionId, true);
          return update(() => ({ ...off(sessionId), status: "live", token }));
        }
        const status: RequestsStatus = body?.code === "needs_migration" ? "needs-migration" : res?.status === 404 ? "unavailable" : "error";
        update(() => ({ ...off(sessionId), status, error: body?.error ?? "Couldn't reach MixInKey." }));
      }),
    [base, sessionId, queue, update]
  );

  const close = useCallback(
    () =>
      queue(() =>
        turnOffShareLink(() => visitorFetch(base, { method: "DELETE" }), {
          onRevoked: () => {
            remember(sessionId, false);
            update(() => off(sessionId));
          },
          onFailed: (error) => update((l) => ({ ...l, error })),
        })
      ),
    [base, sessionId, queue, update]
  );

  // Pick requests up again after a reload or a restart, once the session is on the server.
  useEffect(() => {
    let remembered = link.reopen;
    try {
      remembered ||= localStorage.getItem(OPEN_KEY(sessionId)) === "1";
    } catch {
      // Storage blocked.
    }
    if (!ready || !remembered || status !== "off") return;
    const resume = window.setTimeout(() => void open(), 0);
    return () => window.clearTimeout(resume);
  }, [ready, sessionId, status, link.reopen, open]);

  // What guests see playing: on every change, and now and then in case another write (the crowd link) raced it.
  const nowKey = now ? `${now.position}|${now.track.spotify_id}|${now.show}` : "none";
  const nowRef = useRef(now);
  useEffect(() => {
    nowRef.current = now;
  });
  // In the order they're made: an older write landing last would leave guests (and their taps) on the last track.
  const [publishes] = useState(linkQueue);
  useEffect(() => {
    if (!token) return;
    const publish = () => {
      const value = nowRef.current;
      void publishes(() => visitorFetch(base, { method: "PUT", ...json({ now: value }) })).catch(() => null);
    };
    publish();
    const id = window.setInterval(publish, NOW_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [token, base, nowKey, publishes]);

  const answered = useRef(new Set<string>());
  const position = now?.position ?? null;
  useEffect(() => {
    if (!token) return;
    let live = true;
    const poll = async () => {
      const res = await visitorFetch(base).catch(() => null);
      const body = (await res?.json().catch(() => null)) as { pending?: GuestRequest[]; reactions?: ReactionCounts; position?: number | null; server_time?: string } | null;
      if (!live || !res?.ok || !body) return;
      // A poll that left before the DJ's answer landed would bring the request back for a moment.
      setPending((body.pending ?? []).filter((r) => !answered.current.has(r.id)));
      const serverTime = Date.parse(body.server_time ?? "");
      if (Number.isFinite(serverTime)) setSkewMs(serverTime - Date.now());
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

  // A request that's now playing is marked played, so the guest's page says so. One that doesn't save is owed
  // and tried again every `PLAYED_RETRY_MS`, even after the next track starts (the server keeps played over a late accept).
  const saved = useRef(new Set<string>());
  const owed = useRef(new Set<string>());
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (playingRequest && !saved.current.has(`${base}/${playingRequest}`)) owed.current.add(`${base}/${playingRequest}`);
    if (owed.current.size === 0) return;
    let live = true;
    let timer: number | undefined;
    void Promise.all(
      [...owed.current].map(async (path) => {
        const res = await visitorFetch(path, { method: "PATCH", ...json({ status: "played" }) }).catch(() => null);
        if (!res?.ok) return;
        owed.current.delete(path);
        saved.current.add(path);
      })
    ).then(() => {
      if (live && owed.current.size > 0) timer = window.setTimeout(() => setRetry((n) => n + 1), PLAYED_RETRY_MS);
    });
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [base, playingRequest, retry]);

  const decide = useCallback(
    async (id: string, status: "accepted" | "dismissed", score: number | null = null) => {
      answered.current.add(id);
      setPending((list) => list.filter((r) => r.id !== id));
      await visitorFetch(`${base}/${id}`, { method: "PATCH", ...json({ status, score }) }).catch(() => null);
    },
    [base]
  );

  const url = token && typeof window !== "undefined" ? `${window.location.origin}/request/${token}` : null;
  // Requests waiting on a link that's been turned off aren't shown.
  return { status, token, error, url, pending: token ? pending : [], reactions, skewMs, open, close, decide };
}

export type GuestRequests = ReturnType<typeof useGuestRequests>;
