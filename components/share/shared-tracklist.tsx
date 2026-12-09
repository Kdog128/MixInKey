"use client";

import { useState } from "react";
import { ExternalLink, ListMusic, Play } from "lucide-react";
import { Artwork } from "@/components/artwork";
import { TransitionBadge } from "@/components/mix-badges";
import { ShareFrame, TrackFacts } from "@/components/share/share-frame";
import { useShareView } from "@/components/share/use-share-view";
import { formatGigDate } from "@/lib/gigs/model";
import type { MixEmbed } from "@/lib/mix-embed";
import type { PlayedSource } from "@/lib/review/log";
import type { TracklistTrack, TracklistView } from "@/lib/review/share";
import { EYEBROW_CLASS, SECONDARY_BUTTON_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const SOURCE: Partial<Record<PlayedSource, { label: string; className: string }>> = {
  off_plan: { label: "Off-plan", className: "border-amber-300/40 bg-amber-300/10 text-amber-200" },
  request: { label: "Request", className: "border-emerald-300/40 bg-emerald-300/10 text-emerald-200" },
};

const PROVIDER = { soundcloud: "SoundCloud", mixcloud: "Mixcloud" } as const;

/**
 * `/t/<token>`: a played set as a read-only, 1001Tracklists-style tracklist —
 * the night, the recorded mix when the DJ added one, then every track with
 * when it came in, its cover, BPM and key, the mix into it and whether it was
 * off-plan or a guest's request.
 */
export function SharedTracklist({ token }: { token: string }) {
  const load = useShareView(token, "tracklist");
  return (
    <ShareFrame load={load} loading="Loading the tracklist…">
      {(view) => <TracklistBody view={view} />}
    </ShareFrame>
  );
}

function TracklistBody({ view }: { view: TracklistView }) {
  const date = formatGigDate(view.gig.gig_date);
  const count = view.tracks.length;
  const meta = [date, view.set && count > 0 && `${count} track${count === 1 ? "" : "s"}`, view.set && count > 0 && view.set.length].filter(Boolean).join(" · ");
  return (
    <>
      <header className="flex flex-col gap-2">
        <p className={cn(EYEBROW_CLASS, "flex items-center gap-1.5 text-[#c084fc]")}>
          <ListMusic className="size-3.5" aria-hidden="true" /> Tracklist
          {view.set?.live && <span className="rounded-full border border-emerald-300/40 bg-emerald-300/10 px-1.5 py-px text-[10px] text-emerald-200">Set in progress</span>}
        </p>
        <h1 className="gradient-flow-text text-3xl font-bold tracking-tight md:text-4xl">{view.gig.name}</h1>
        {meta && <p className="text-sm text-muted-foreground" data-testid="tracklist-meta">{meta}</p>}
      </header>

      {view.mix && <MixPlayer mix={view.mix} name={view.gig.name} />}

      {count === 0 ? (
        <p className="rounded-2xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
          {view.set ? "Nothing has been played in this set yet." : "This set hasn’t been played yet. The tracklist appears here once it has."}
        </p>
      ) : (
        <ol className="flex flex-col divide-y divide-border/60 rounded-2xl border border-border bg-black/20 px-3 backdrop-blur-sm md:px-4" aria-label="Tracklist">
          {view.tracks.map((track, i) => (
            <TracklistRow key={track.number} track={track} previous={view.tracks[i - 1] ?? null} />
          ))}
        </ol>
      )}
    </>
  );
}

function TracklistRow({ track, previous }: { track: TracklistTrack; previous: TracklistTrack | null }) {
  const source = SOURCE[track.source];
  return (
    <li className="grid grid-cols-[2.5rem_2.75rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 py-3 md:grid-cols-[3rem_3rem_minmax(0,1fr)_auto] md:items-center" data-testid="tracklist-row">
      <span className="row-span-2 flex flex-col font-mono tabular-nums md:row-span-1">
        <span className="text-[11px] text-muted-foreground">{String(track.number).padStart(2, "0")}</span>
        <span className="text-xs text-foreground/85" data-testid="tracklist-time">
          {track.timestamp}
        </span>
      </span>
      <Artwork src={track.artwork_url} className="row-span-2 size-11 rounded-lg md:row-span-1 md:size-12" />
      <div className="min-w-0 self-end md:self-center">
        <p className="truncate text-sm font-semibold">{track.title}</p>
        <p className="truncate text-xs text-muted-foreground">{track.artist}</p>
      </div>
      <div className="col-start-3 flex flex-wrap items-center gap-1.5 md:col-start-4 md:row-start-1 md:flex-col md:items-end">
        <TrackFacts bpm={track.bpm} camelot={track.camelot} musicalKey={track.musical_key} />
        {(source || (previous && track.transition)) && (
          <span className="flex flex-wrap items-center gap-1.5 md:justify-end">
            {source && <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-semibold", source.className)}>{source.label}</span>}
            {previous && <TransitionBadge from={previous} to={track} variant="compact" />}
          </span>
        )}
      </div>
    </li>
  );
}

/** The DJ's recording: the provider's player loads only when the listener asks (no third-party requests before that). */
function MixPlayer({ mix, name }: { mix: MixEmbed; name: string }) {
  const [open, setOpen] = useState(false);
  const provider = PROVIDER[mix.provider];
  return (
    <section aria-label="The recorded mix" className="flex flex-col gap-2">
      {open ? (
        <iframe
          title={`${provider} player: ${name}`}
          src={mix.embed_url}
          height={mix.height}
          className="block w-full overflow-hidden rounded-2xl border border-border bg-black/40"
          allow="autoplay; encrypted-media"
          sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : (
        <div className="flex items-center gap-3 rounded-2xl border border-border bg-black/20 p-3 backdrop-blur-sm" style={{ minHeight: mix.height }}>
          <button type="button" onClick={() => setOpen(true)} className="flex size-12 flex-shrink-0 items-center justify-center rounded-full border border-[#a855f7]/50 bg-[#a855f7]/20 text-[#e9d5ff] transition-colors hover:bg-[#a855f7]/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50" aria-label={`Play the mix on ${provider}`}>
            <Play className="size-5 translate-x-px" fill="currentColor" aria-hidden="true" />
          </button>
          <div className="min-w-0">
            <p className="text-sm font-semibold">Listen to the set</p>
            <p className="text-xs text-muted-foreground">Recorded mix on {provider}. The player loads from {provider} when you press play.</p>
          </div>
        </div>
      )}
      <a href={mix.url} target="_blank" rel="noopener noreferrer" className={cn(SECONDARY_BUTTON_CLASS, "self-start border-transparent px-1.5 py-1 text-xs text-muted-foreground")}>
        Open on {provider} <ExternalLink className="size-3.5" aria-hidden="true" />
      </a>
    </section>
  );
}
