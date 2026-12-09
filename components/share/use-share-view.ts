"use client";

/**
 * A shared link's view for its public page (`/t/<token>`, `/s/<token>`):
 * one read of `GET /api/share/<token>`, not cached. `gone` covers a revoked,
 * expired or unknown link and a link of the other kind (a pool link opened
 * as a tracklist), so a stranger only ever learns "this link doesn't work".
 *
 * Key exports: `useShareView`, `ShareLoad`.
 */
import { useEffect, useState } from "react";
import { SHARE_GONE_MESSAGE, type PoolShareView, type ShareView, type TracklistView } from "@/lib/review/share";

type Views = { tracklist: TracklistView; pool: PoolShareView };

export type ShareLoad<K extends keyof Views> = { status: "loading" } | { status: "ready"; view: Views[K] } | { status: "gone" | "error"; message: string };

export function useShareView<K extends keyof Views>(token: string, kind: K): ShareLoad<K> {
  const [load, setLoad] = useState<ShareLoad<K>>({ status: "loading" });
  useEffect(() => {
    let live = true;
    void (async () => {
      const res = await fetch(`/api/share/${encodeURIComponent(token)}`, { cache: "no-store" }).catch(() => null);
      const body = (await res?.json().catch(() => null)) as (ShareView & { error?: string }) | null;
      if (!live) return;
      if (res?.ok && body?.kind === kind) return setLoad({ status: "ready", view: (body as Record<K, Views[K]>)[kind] });
      if (res?.ok || res?.status === 404) return setLoad({ status: "gone", message: SHARE_GONE_MESSAGE });
      setLoad({ status: "error", message: body?.error ?? "Can’t load this link right now. Check your connection and try again." });
    })();
    return () => {
      live = false;
    };
  }, [token, kind]);
  return load;
}
