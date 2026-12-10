"use client";

import { useEffect, useRef, useState } from "react";
import { REACTIONS, type ReactionCounts, type ReactionKind } from "@/lib/requests/model";
import { crowdMood, meterShares, totalTaps } from "@/lib/requests/reactions";
import { cn } from "@/lib/utils";

const BAR: Record<ReactionKind, string> = { fire: "bg-orange-400", ice: "bg-sky-400", hands: "bg-fuchsia-400" };
const MOOD: Record<ReactionKind, string> = { fire: "The room is on fire", ice: "The room is cooling off", hands: "Hands in the air" };

/**
 * The crowd's live reaction meter for now playing (Perform mode, Chill
 * mode): the 🔥 / ❄️ / 🙌 taps from the request page as counts and one
 * stacked bar of their shares, the room's mood once a few taps agree, and a
 * short glow when new taps arrive. Quiet when nobody has tapped.
 */
export function ReactionMeter({ counts, className }: { counts: ReactionCounts; className?: string }) {
  const total = totalTaps(counts);
  const shares = meterShares(counts);
  const mood = crowdMood(counts);
  const [glow, setGlow] = useState(false);
  const last = useRef(total);
  useEffect(() => {
    const grew = total > last.current;
    last.current = total;
    // Fewer taps (a new track): no glow, even if one had just started (its off timer was cancelled with the last run).
    if (!grew) {
      const off = window.setTimeout(() => setGlow(false), 0);
      return () => window.clearTimeout(off);
    }
    const on = window.setTimeout(() => setGlow(true), 0);
    const off = window.setTimeout(() => setGlow(false), 900);
    return () => {
      window.clearTimeout(on);
      window.clearTimeout(off);
    };
  }, [total]);

  return (
    <section
      aria-label="Crowd reactions"
      className={cn("flex flex-col gap-1.5 rounded-xl border border-border px-3 py-2 transition-shadow duration-700", glow && "shadow-[0_0_24px_rgba(251,146,60,0.35)]", className)}
      data-testid="reaction-meter"
      data-total={total}
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] font-semibold uppercase tracking-widest text-foreground/60">Crowd</p>
        <p className="flex items-center gap-3 font-mono text-sm text-foreground" aria-live="polite">
          {REACTIONS.map(({ kind, emoji, label }) => (
            <span key={kind} className="inline-flex items-center gap-1" aria-label={`${label}: ${counts[kind]}`} data-reaction={kind} data-count={counts[kind]}>
              <span aria-hidden="true">{emoji}</span>
              {counts[kind]}
            </span>
          ))}
        </p>
      </div>
      <div className="flex h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
        {REACTIONS.map(({ kind }) => (
          <span key={kind} className={cn("h-full transition-[width] duration-500", BAR[kind])} style={{ width: `${shares[kind] * 100}%` }} />
        ))}
      </div>
      <p className="truncate text-xs text-foreground/60">{total === 0 ? "No taps on this track yet" : (mood && MOOD[mood]) || `${total} ${total === 1 ? "tap" : "taps"} on this track`}</p>
    </section>
  );
}
