"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { sendReactions } from "@/components/guest/use-guest-api";
import { EMPTY_COUNTS, MAX_TAPS_PER_SEND, REACTIONS, type ReactionCounts, type ReactionKind } from "@/lib/requests/model";
import { totalTaps } from "@/lib/requests/reactions";
import { cn } from "@/lib/utils";

/** Taps wait this long for company before they go, so a burst is one request. */
const BATCH_MS = 1200;

const GLOW: Record<ReactionKind, string> = {
  fire: "active:shadow-[0_0_36px_rgba(251,146,60,0.55)] data-[hot=true]:shadow-[0_0_36px_rgba(251,146,60,0.55)]",
  ice: "active:shadow-[0_0_36px_rgba(56,189,248,0.55)] data-[hot=true]:shadow-[0_0_36px_rgba(56,189,248,0.55)]",
  hands: "active:shadow-[0_0_36px_rgba(232,121,249,0.55)] data-[hot=true]:shadow-[0_0_36px_rgba(232,121,249,0.55)]",
};

/**
 * The crowd's tap reactions on the request page: three big buttons (🔥 / ❄️
 * / 🙌) for the track playing now. Taps batch for `BATCH_MS` (at most
 * `MAX_TAPS_PER_SEND` of each per batch) and go to the DJ's live meter; the
 * room's totals come back. Off until the music is on.
 */
export function GuestReactions({ token, live, position = null }: { token: string; live: boolean; position?: number | null }) {
  const pending = useRef<ReactionCounts>({ ...EMPTY_COUNTS });
  const timer = useRef<number | null>(null);
  /** Batches go one at a time, in order, so an older answer can't roll the totals back. */
  const sending = useRef<Promise<void>>(Promise.resolve());
  const mounted = useRef(true);
  const [room, setRoom] = useState<ReactionCounts | null>(null);
  const [mine, setMine] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [hot, setHot] = useState<ReactionKind | null>(null);

  const flush = useCallback(() => {
    timer.current = null;
    sending.current = sending.current.then(async () => {
      const counts = pending.current;
      pending.current = { ...EMPTY_COUNTS };
      if (totalTaps(counts) === 0) return;
      const result = await sendReactions(token, counts, position);
      if (!mounted.current) return;
      if ("reactions" in result) {
        setRoom(result.reactions);
        setNote(null);
      } else setNote(result.error);
    });
  }, [token, position]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current != null) window.clearTimeout(timer.current);
    };
  }, []);

  function tap(kind: ReactionKind) {
    if (pending.current[kind] < MAX_TAPS_PER_SEND) pending.current = { ...pending.current, [kind]: pending.current[kind] + 1 };
    setMine((n) => n + 1);
    setHot(kind);
    window.setTimeout(() => setHot((current) => (current === kind ? null : current)), 220);
    navigator.vibrate?.(12);
    timer.current ??= window.setTimeout(flush, BATCH_MS);
  }

  return (
    <section aria-label="React to this track" className="flex flex-col gap-3" data-testid="guest-reactions">
      <div className="grid grid-cols-3 gap-3">
        {REACTIONS.map(({ kind, emoji, label }) => (
          <button
            key={kind}
            type="button"
            disabled={!live}
            onClick={() => tap(kind)}
            data-hot={hot === kind}
            aria-label={label}
            className={cn(
              "flex aspect-square flex-col items-center justify-center gap-1 rounded-3xl border border-white/10 bg-white/[0.04] text-5xl transition-[transform,box-shadow,background-color] duration-150",
              "active:scale-95 data-[hot=true]:scale-95 data-[hot=true]:bg-white/[0.09] motion-reduce:transition-none",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/60 disabled:opacity-35",
              GLOW[kind]
            )}
          >
            <span aria-hidden="true">{emoji}</span>
            <span className="font-mono text-xs text-foreground/70" data-testid={`room-${kind}`}>
              {room ? room[kind] : " "}
            </span>
          </button>
        ))}
      </div>
      <p className="min-h-5 text-center text-sm text-foreground/65" aria-live="polite">
        {!live ? "Reactions open when the music’s on." : note ?? (mine === 0 ? "Tap as often as you feel it — the DJ sees it live." : room ? `${totalTaps(room)} taps in the room on this track` : "Sending…")}
      </p>
    </section>
  );
}
