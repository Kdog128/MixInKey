"use client";

import { Library } from "lucide-react";
import { Artwork } from "@/components/artwork";
import { ShareFrame, TrackFacts } from "@/components/share/share-frame";
import { useShareView } from "@/components/share/use-share-view";
import { TrackLinkOuts } from "@/components/track-links";
import { formatGigDate } from "@/lib/gigs/model";
import type { PoolShareView } from "@/lib/review/share";
import { EYEBROW_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/**
 * `/s/<token>`: a gig's track pool, read-only — the gig's name and date and
 * the tracks with cover, BPM, key, up to three genres and their SoundCloud /
 * Hypeddit pages. Never the brief, notes, bench or reactions.
 */
export function SharedPool({ token }: { token: string }) {
  const load = useShareView(token, "pool");
  return (
    <ShareFrame load={load} loading="Loading the pool…">
      {(view) => <PoolBody view={view} />}
    </ShareFrame>
  );
}

function PoolBody({ view }: { view: PoolShareView }) {
  const date = formatGigDate(view.gig.gig_date);
  const count = view.tracks.length;
  return (
    <>
      <header className="flex flex-col gap-2">
        <p className={cn(EYEBROW_CLASS, "flex items-center gap-1.5 text-[#c084fc]")}>
          <Library className="size-3.5" aria-hidden="true" /> Track pool
        </p>
        <h1 className="gradient-flow-text text-3xl font-bold tracking-tight md:text-4xl">{view.gig.name}</h1>
        <p className="text-sm text-muted-foreground" data-testid="pool-meta">
          {[date, `${count} track${count === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}
        </p>
      </header>
      {count === 0 ? (
        <p className="rounded-2xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">The pool is empty for now.</p>
      ) : (
        <ol className="flex flex-col divide-y divide-border/60 rounded-2xl border border-border bg-black/20 px-3 backdrop-blur-sm md:px-4" aria-label="Track pool">
          {view.tracks.map((track) => (
            <li key={track.number} className="grid grid-cols-[1.75rem_2.75rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 py-3 md:grid-cols-[2rem_3rem_minmax(0,1fr)_auto] md:items-center" data-testid="pool-row">
              <span className="row-span-2 pt-0.5 font-mono text-[11px] tabular-nums text-muted-foreground md:row-span-1 md:pt-0">{String(track.number).padStart(2, "0")}</span>
              <Artwork src={track.artwork_url} className="row-span-2 size-11 rounded-lg md:row-span-1 md:size-12" />
              <div className="min-w-0 self-end md:self-center">
                <p className="truncate text-sm font-semibold">
                  {track.title}
                  {track.mix && <span className="font-normal text-muted-foreground"> ({track.mix})</span>}
                </p>
                <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="truncate">{[track.artist, ...track.genres].join(" · ")}</span>
                  <TrackLinkOuts links={track.links} title={track.title} className="-my-0.5" />
                </p>
              </div>
              <TrackFacts bpm={track.bpm} camelot={track.camelot} musicalKey={track.musical_key} className="col-start-3 md:col-start-4 md:row-start-1 md:justify-end" />
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
