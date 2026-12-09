"use client";

import { Check, Clock } from "lucide-react";
import { formatDuration } from "@/lib/perform/timing";
import { REACTIONS, type ReactionKind } from "@/lib/requests/model";
import { meterShares, totalTaps } from "@/lib/requests/reactions";
import type { SetReview } from "@/lib/review/review";
import { cn } from "@/lib/utils";

const BAR: Record<ReactionKind, string> = { fire: "bg-orange-400", ice: "bg-sky-400", hands: "bg-fuchsia-400" };

/**
 * The crowd's taps (🔥 / ❄️ / 🙌 from the request page) per played track as
 * counts and a stacked bar in the live meter's colours, the set's totals,
 * and the transitions that got the biggest response.
 */
export function CrowdReactions({ review }: { review: SetReview }) {
  const tapped = review.played.filter((p) => totalTaps(p.reactions) > 0);
  if (tapped.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No crowd taps this set. Open guest requests in Perform mode and the crowd can react with 🔥 ❄️ 🙌 from their phones.
      </p>
    );
  }
  const most = Math.max(...tapped.map((p) => totalTaps(p.reactions)));
  return (
    <div className="flex flex-col gap-4">
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-sm text-foreground" aria-label="Crowd taps over the set">
        {REACTIONS.map(({ kind, emoji, label }) => (
          <span key={kind} className="inline-flex items-center gap-1" aria-label={`${label}: ${review.reactions.total[kind]}`}>
            <span aria-hidden="true">{emoji}</span>
            {review.reactions.total[kind]}
          </span>
        ))}
        <span className="font-sans text-xs text-muted-foreground">over {tapped.length} {tapped.length === 1 ? "track" : "tracks"}</span>
      </p>

      {review.reactions.top.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-xs font-semibold text-foreground">Biggest response</h3>
          <ol className="flex flex-col gap-1.5" aria-label="Transitions with the biggest crowd response">
            {review.reactions.top.map((t, i) => (
              <li key={t.to} className="flex min-w-0 items-baseline gap-2 text-sm" data-testid="top-response">
                <span className="font-mono text-xs text-muted-foreground">{i + 1}.</span>
                <span className="min-w-0 truncate">
                  <span className="text-foreground/70">{review.played[t.from].track.name}</span>
                  <span className="text-muted-foreground"> → </span>
                  <span className="font-medium text-foreground">{review.played[t.to].track.name}</span>
                </span>
                <span className="ml-auto flex-shrink-0 font-mono text-xs text-foreground/80">
                  {t.response} 🔥🙌{t.lift !== 0 && <span className="text-muted-foreground"> ({t.lift > 0 ? "+" : "−"}{Math.abs(t.lift)})</span>}
                </span>
              </li>
            ))}
          </ol>
          <p className="text-[11px] text-muted-foreground">🔥 + 🙌 taps on the track the mix went into; in brackets, how much warmer the room got than on the track before.</p>
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <h3 className="text-xs font-semibold text-foreground">Per track</h3>
        <ul className="flex flex-col gap-2" aria-label="Crowd taps per track">
          {tapped.map((p) => {
            const shares = meterShares(p.reactions);
            const total = totalTaps(p.reactions);
            return (
              <li key={p.position} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1" data-testid="track-reactions">
                <span className="truncate text-sm text-foreground">
                  <span className="mr-1.5 font-mono text-xs text-muted-foreground">{p.position + 1}</span>
                  {p.track.name}
                </span>
                <span className="flex items-center gap-2 font-mono text-xs text-foreground/80">
                  {REACTIONS.map(({ kind, emoji, label }) => (
                    <span key={kind} aria-label={`${label}: ${p.reactions[kind]}`} className={cn(p.reactions[kind] === 0 && "opacity-40")}>
                      {emoji}
                      {p.reactions[kind]}
                    </span>
                  ))}
                </span>
                <div className="col-span-2 flex h-1.5 overflow-hidden rounded-full bg-white/5" aria-hidden="true">
                  <div className="flex h-full" style={{ width: `${(total / most) * 100}%` }}>
                    {REACTIONS.map(({ kind }) => (
                      <span key={kind} className={cn("h-full", BAR[kind])} style={{ width: `${shares[kind] * 100}%` }} />
                    ))}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

/** The guest requests the DJ took (`request_accepted`), with their score and whether they got played. */
export function RequestsTaken({ review }: { review: SetReview }) {
  if (review.requests.length === 0) {
    return <p className="text-sm text-muted-foreground">No guest requests taken this set.</p>;
  }
  const start = review.played[0]?.at ?? 0;
  return (
    <ul className="flex flex-col gap-2" aria-label="Requests taken">
      {review.requests.map((r, i) => (
        <li key={r.id ?? i} className="flex min-w-0 items-center gap-3 text-sm" data-testid="request-taken">
          {r.played ? <Check className="size-4 flex-shrink-0 text-emerald-300" aria-label="Played" /> : <Clock className="size-4 flex-shrink-0 text-muted-foreground" aria-label="Not played" />}
          <span className="min-w-0 flex-1 truncate">
            <span className="font-medium text-foreground">{r.track?.name ?? "A request"}</span>
            {r.track?.artist && <span className="text-muted-foreground"> · {r.track.artist}</span>}
          </span>
          <span className="flex-shrink-0 text-xs text-muted-foreground">
            {r.guest ? `from ${r.guest} · ` : ""}taken at {formatDuration(Math.max(0, r.at - start))}
            {r.score != null ? ` · fit ${Math.round(r.score)}/100` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}
