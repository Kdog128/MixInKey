"use client";

import type { ReactNode } from "react";
import { ListPlus, Loader2, Repeat } from "lucide-react";
import { Artwork } from "@/components/artwork";
import { TransitionBadge } from "@/components/mix-badges";
import type { PerformTrack } from "@/lib/perform/state";
import { FIT_SOURCE_LABELS, type FitCandidate, type RankedFit } from "@/lib/plan/fits";
import { PRESET_IDS, PRESETS, type PresetId } from "@/lib/visualizer/settings";
import { EYEBROW_CLASS, SECONDARY_BUTTON_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** How many queued tracks the panel lists before "+N more". */
const SHOWN = 4;

const ROW = "flex min-w-0 items-center gap-3 rounded-xl border border-white/10 bg-black/30 px-2.5 py-2";

function origin(track: PerformTrack): string | null {
  if (track.request) return `Request${track.request.guest ? ` · ${track.request.guest}` : ""}`;
  return track.off_plan ? FIT_SOURCE_LABELS[track.off_plan.source] : null;
}

function Section({ title, aside, children, label }: { title: string; aside?: ReactNode; children: ReactNode; label?: string }) {
  return (
    <section aria-label={label ?? title} className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className={EYEBROW_CLASS}>{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/**
 * Chill mode's side panel: what's queued (each with the blend into it), the
 * best fits for what's playing with "Play next", the rolling switch (keep
 * adding compatible tracks when the queue runs low), the guest requests
 * (`requests`, when the request link is on) and the visual preset.
 */
export function ChillQueue({
  playing,
  queued,
  fits,
  loadingFits,
  note,
  rolling,
  onRolling,
  onPlayNext,
  preset,
  onPreset,
  safe,
  requests,
}: {
  playing: PerformTrack | null;
  queued: readonly PerformTrack[];
  fits: readonly RankedFit<FitCandidate>[];
  loadingFits: boolean;
  note: string | null;
  rolling: boolean;
  onRolling: (on: boolean) => void;
  onPlayNext: (fit: FitCandidate) => void;
  preset: PresetId;
  onPreset: (preset: PresetId) => void;
  safe: boolean;
  requests?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-5">
      <Section title="Up next" aside={<span className="text-[11px] text-foreground/60">{queued.length} queued</span>}>
        {queued.length === 0 ? (
          <p className="text-sm text-foreground/60">Nothing queued. {rolling ? "Finding a track that fits…" : "Play one of the fits below, or turn rolling on."}</p>
        ) : (
          <ol className="flex flex-col gap-1.5" aria-label="Queue" data-testid="chill-queue">
            {queued.slice(0, SHOWN).map((track, i) => {
              const before = i === 0 ? playing : queued[i - 1];
              const from = origin(track);
              return (
                <li key={track.key} className={ROW}>
                  <Artwork src={track.image} className="size-10" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">{track.name}</span>
                    <span className="block truncate text-xs text-foreground/60">
                      {track.artist}
                      {from && ` · ${from}`}
                    </span>
                  </span>
                  {before && <TransitionBadge from={before} to={track} variant="compact" />}
                </li>
              );
            })}
            {queued.length > SHOWN && <li className="px-1 text-xs text-foreground/55">+{queued.length - SHOWN} more</li>}
          </ol>
        )}
      </Section>

      <Section
        title="Fits what’s playing"
        label="Fits what's playing"
        aside={
          <button
            type="button"
            role="switch"
            aria-checked={rolling}
            aria-label="Rolling recommendations"
            onClick={() => onRolling(!rolling)}
            className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50", rolling ? "border-[#a855f7]/50 bg-[#a855f7]/15 text-[#d8b4fe]" : "border-white/15 text-foreground/60 hover:text-foreground")}
            title="Rolling: when fewer than three tracks are queued, the best fit joins the end"
          >
            <Repeat className="size-3.5" />
            Rolling {rolling ? "on" : "off"}
          </button>
        }
      >
        {loadingFits && fits.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-foreground/60">
            <Loader2 className="size-4 animate-spin" />
            Looking for tracks that blend…
          </p>
        ) : fits.length === 0 ? (
          <p className="text-sm text-foreground/60">Nothing in the pool or the recs engine blends with this one.</p>
        ) : (
          <ul className="flex flex-col gap-1.5" data-testid="chill-fits">
            {fits.map(({ track }) => (
              <li key={track.spotify_id} className={ROW}>
                <Artwork src={track.artwork_url} className="size-10" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">{track.title}</span>
                  <span className="block truncate text-xs text-foreground/60">
                    {track.artist} · {FIT_SOURCE_LABELS[track.source]}
                  </span>
                </span>
                {playing && <TransitionBadge from={playing} to={track} variant="compact" />}
                <button type="button" onClick={() => onPlayNext(track)} aria-label={`Play ${track.title} next`} title="Play next" className={cn(SECONDARY_BUTTON_CLASS, "size-8 flex-shrink-0 border-white/15 p-0")}>
                  <ListPlus className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {note && <p className="text-[11px] text-foreground/55">{note}</p>}
      </Section>

      {requests}

      <Section title="Visuals" aside={<span className="text-[11px] text-foreground/60">{safe ? "Safe mode on" : "Safe mode off"}</span>}>
        <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Visual preset">
          {PRESET_IDS.map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={preset === id}
              onClick={() => onPreset(id)}
              title={PRESETS[id].hint}
              className={cn("rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50", preset === id ? "border-[#a855f7]/50 bg-[#a855f7]/15 text-[#d8b4fe]" : "border-white/10 bg-black/30 text-foreground/70 hover:text-foreground")}
            >
              {PRESETS[id].label}
            </button>
          ))}
        </div>
      </Section>
    </div>
  );
}
