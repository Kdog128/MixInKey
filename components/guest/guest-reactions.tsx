"use client";

import { useEffect, useState } from "react";
import { sendReactions } from "@/components/guest/use-guest-api";
import { REACTIONS, type ReactionCounts, type ReactionKind } from "@/lib/requests/model";
import { totalTaps } from "@/lib/requests/reactions";
import { tapSender } from "@/lib/requests/tap-sender";
import { cn } from "@/lib/utils";

const GLOW: Record<ReactionKind, string> = {
  fire: "active:shadow-[0_0_36px_rgba(251,146,60,0.55)] data-[hot=true]:shadow-[0_0_36px_rgba(251,146,60,0.55)]",
  ice: "active:shadow-[0_0_36px_rgba(56,189,248,0.55)] data-[hot=true]:shadow-[0_0_36px_rgba(56,189,248,0.55)]",
  hands: "active:shadow-[0_0_36px_rgba(232,121,249,0.55)] data-[hot=true]:shadow-[0_0_36px_rgba(232,121,249,0.55)]",
};

/**
 * The crowd's tap reactions on the request page: three big buttons (🔥 / ❄️
 * / 🙌) for the track playing now. Taps go to the DJ's live meter in
 * batches, paced to the server's limit (`tapSender`); the room's totals come
 * back. Off until the music is on.
 */
export function GuestReactions({ token, live, position = null }: { token: string; live: boolean; position?: number | null }) {
  const [room, setRoom] = useState<ReactionCounts | null>(null);
  const [mine, setMine] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [hot, setHot] = useState<ReactionKind | null>(null);
  // Batching, pacing and retries (`tapSender`); a new track remounts this, so `token` and `position` are fixed here.
  const [sender] = useState(() =>
    tapSender(
      (counts) => sendReactions(token, counts, position),
      (answer) => {
        if ("reactions" in answer) {
          setRoom(answer.reactions);
          setNote(null);
        } else setNote(answer.error);
      }
    )
  );
  useEffect(() => {
    sender.start();
    return () => sender.stop();
  }, [sender]);

  function tap(kind: ReactionKind) {
    sender.tap(kind);
    setMine((n) => n + 1);
    setHot(kind);
    window.setTimeout(() => setHot((current) => (current === kind ? null : current)), 220);
    navigator.vibrate?.(12);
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
