"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/components/ui/toast";
import { TOASTS, type Toast } from "@/lib/dig/copy";
import {
  DigApiError,
  fetchGigDig,
  lockTrack,
  promoteTrack,
  reactToTrack,
  reorderPool,
  sortPool as sortPoolOnServer,
  startResearch,
} from "@/lib/dig/client";
import { POLL_MS, type DigView, type Reaction } from "@/lib/dig/model";
import { sortPool, type PoolSort } from "@/lib/dig/sort";
import { moveItem, poolIds } from "@/lib/dig/view";
import { viewOrder } from "@/lib/dig/view-order";
import { GigsApiError } from "@/lib/gigs/client";
import type { Gig } from "@/lib/gigs/model";

/** How long a replacement or promoted row stays highlighted (Krate). */
const HIGHLIGHT_MS = 2200;

export type GigLoad =
  | { kind: "loading" }
  | { kind: "ready" }
  | { kind: "missing" }
  | { kind: "unavailable"; error: GigsApiError }
  | { kind: "error"; message: string };

const failureToast = (err: unknown, fallback: (message: string) => Toast): Toast =>
  err instanceof DigApiError && err.toast ? err.toast : fallback(err instanceof Error ? err.message : "Something went wrong");

/**
 * The gig page's state: the gig and its Dig view from `GET /api/gigs/[id]`,
 * polled every `POLL_MS` while `dig.poll` (hidden tabs too: a poll also
 * resumes a run whose worker died). Polls that fail keep the last data, set
 * `stale` ("Your gig is safe…") and keep retrying.
 * Mutations swap in the `DigView` they return, show the API's toast, and
 * highlight a replacement for 2.2 s. When polls and mutations overlap, the
 * newest view wins (`viewOrder`): a slow earlier mutation or a poll that
 * left before a mutation landed can't undo it, and overlapping mutations
 * end with one fresh read of the server's view. `setGig` is for a gig the
 * page just saved: a poll that left before it carries the gig from before
 * the save, so it doesn't put that one back.
 */
export function useGigDig(id: string) {
  const [gig, setGigState] = useState<Gig | null>(null);
  const [dig, setDig] = useState<DigView | null>(null);
  const [digError, setDigError] = useState<{ code: string; error: string } | null>(null);
  const [load, setLoad] = useState<GigLoad>({ kind: "loading" });
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [order] = useState(viewOrder);
  const loaded = useRef(false);
  const watchedRefills = useRef(new Set<string>());
  const gigSaves = useRef(0);

  const refresh = useCallback(async () => {
    const current = order.poll();
    const saves = gigSaves.current;
    try {
      const res = await fetchGigDig(id);
      if (!current()) return;
      loaded.current = true;
      if (saves === gigSaves.current) setGigState(res.gig);
      setDig(res.dig);
      setDigError(res.dig ? null : res.dig_error);
      setLoad({ kind: "ready" });
      setStale(false);
    } catch (err) {
      if (loaded.current) setStale(true);
      else if (err instanceof DigApiError && err.status === 404) setLoad({ kind: "missing" });
      else if (err instanceof DigApiError && err.status === 503) setLoad({ kind: "unavailable", error: new GigsApiError(err.message, 503, err.code) });
      else setLoad({ kind: "error", message: err instanceof Error ? err.message : "Couldn't load the gig" });
    } finally {
      setTick((t) => t + 1);
    }
  }, [id, order]);

  // First load at once, then every POLL_MS while there's something to watch.
  const polling = Boolean(dig?.poll) || stale;
  useEffect(() => {
    if (tick > 0 && !polling) return;
    const timer = window.setTimeout(() => void refresh(), tick === 0 ? 0 : POLL_MS);
    return () => window.clearTimeout(timer);
  }, [polling, tick, refresh]);

  // A refill that this page saw running and that ended with nothing found gets Krate's "Bench couldn't refill" toast.
  useEffect(() => {
    const refill = dig?.refill;
    if (!refill) return;
    if (refill.active) watchedRefills.current.add(refill.id);
    else if (watchedRefills.current.delete(refill.id) && refill.error_code === "bench_stuck") toast(TOASTS.benchStuck());
  }, [dig?.refill]);

  useEffect(() => {
    if (!highlight) return;
    const timer = window.setTimeout(() => setHighlight(null), HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [highlight]);

  const setGig = useCallback((saved: Gig) => {
    gigSaves.current++;
    setGigState(saved);
  }, []);

  /** Runs a mutation for `key` (a row id, or "pool"/"research"), applies its DigView and toast. */
  const mutate = useCallback(
    async <T extends { dig: DigView; toast?: Toast | null }>(key: string, run: () => Promise<T>, onError: (message: string) => Toast) => {
      const settle = order.mutation();
      setBusy(key);
      try {
        const res = await run();
        const { apply, reconcile } = settle();
        if (apply) {
          setDig(res.dig);
          if (res.dig.refill?.active) watchedRefills.current.add(res.dig.refill.id);
        }
        // Overlapping mutations may have been saved in another order: read the server's view once they've all settled.
        if (reconcile) void refresh();
        if (res.toast) toast(res.toast);
        return res;
      } catch (err) {
        settle();
        toast(failureToast(err, onError));
        void refresh();
        return null;
      } finally {
        setBusy(null);
      }
    },
    [refresh, order]
  );

  const react = async (trackId: string, reaction: Reaction | null) => {
    const res = await mutate(trackId, () => reactToTrack(id, trackId, reaction), TOASTS.reactionFailed);
    if (res?.replacement) setHighlight(res.replacement.id);
  };

  const lock = (trackId: string, locked: boolean) =>
    mutate(trackId, () => lockTrack(id, trackId, locked), (message) => ({ title: "Could not lock", description: message, variant: "destructive" }));

  const promote = async (trackId: string, index?: number) => {
    const res = await mutate(trackId, () => promoteTrack(id, trackId, index), TOASTS.addFailed);
    if (res) setHighlight(trackId);
  };

  /** A drag within the pool: reorder at once, then save every id in the new order. */
  const move = (from: number, to: number) => {
    if (!dig || from === to) return;
    const pool = moveItem(dig.pool, from, to);
    setDig({ ...dig, pool, pool_ordered: true });
    void mutate("pool", () => reorderPool(id, poolIds(pool)), (message) => ({ title: "Could not save the order", description: message, variant: "destructive" }));
  };

  const sort = (by: PoolSort) => {
    if (!dig) return;
    setDig({ ...dig, pool: sortPool(dig.pool, by), pool_ordered: by !== "current" || dig.pool_ordered });
    void mutate("pool", () => sortPoolOnServer(id, by), (message) => ({ title: "Could not sort", description: message, variant: "destructive" }));
  };

  const research = () =>
    mutate("research", () => startResearch(id), (message) => ({ title: "Research didn't start", description: message, variant: "destructive" }));

  return { gig, setGig, dig, digError, load, stale, busy, highlight, react, lock, promote, move, sort, research, refresh };
}
