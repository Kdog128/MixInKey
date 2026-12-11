"use client";

import { SkipForward } from "lucide-react";
import { Artwork } from "@/components/artwork";
import { TrackMarkMenu } from "@/components/graveyard/track-mark-menu";
import { KeyShiftNote } from "@/components/key-shift";
import { TransitionBadge } from "@/components/mix-badges";
import { TapTempo } from "@/components/tap-tempo";
import { markInput } from "@/lib/graveyard/client";
import { transitionKeyShift } from "@/lib/key-shift";
import { FIT_SOURCE_LABELS } from "@/lib/plan/fits";
import type { PerformTrack } from "@/lib/perform/state";
import { formatDuration, type MixCue } from "@/lib/perform/timing";
import { COHESIVE_INNER_CARD_CLASS, EYEBROW_CLASS, SECONDARY_BUTTON_CLASS, artworkBackdrop, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const CARD = cn(COHESIVE_INNER_CARD_CLASS, "relative flex min-w-0 flex-col gap-4 p-4 md:p-5");

function Readings({ track, size, onTaps }: { track: PerformTrack; size: "lg" | "md"; onTaps?: (taps: readonly number[]) => void }) {
  const big = size === "lg";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className={cn("rounded-lg border border-white/15 bg-black/40 px-3 py-1 font-mono font-bold tabular-nums text-foreground", big ? "text-2xl md:text-4xl" : "text-xl md:text-2xl")}>
        <TapTempo bpm={track.bpm} title={track.name} onTaps={onTaps}>
          {track.bpm != null ? Math.round(track.bpm) : "—"}
        </TapTempo>
        <span className={cn("ml-1.5 font-sans font-semibold text-foreground/60", big ? "text-sm md:text-base" : "text-xs md:text-sm")}>BPM</span>
      </span>
      <span
        className={cn("rounded-lg border border-white/15 bg-black/40 px-3 py-1 font-mono font-bold text-foreground", big ? "text-2xl md:text-4xl" : "text-xl md:text-2xl")}
        aria-label={`Camelot ${track.camelot_label ?? "unknown"}`}
      >
        {track.camelot_label ?? "—"}
      </span>
      {track.off_plan && (
        <span className="rounded-full border border-[#a855f7]/50 bg-[#a855f7]/15 px-2.5 py-1 text-xs font-semibold text-[#d8b4fe]">
          Off-plan · {FIT_SOURCE_LABELS[track.off_plan.source]}
        </span>
      )}
      {track.request && (
        <span className="rounded-full border border-fuchsia-300/45 bg-fuchsia-500/15 px-2.5 py-1 text-xs font-semibold text-fuchsia-200" data-testid="request-pill">
          Request{track.request.guest && ` · ${track.request.guest}`}
        </span>
      )}
    </div>
  );
}

const CUE_TONE: Record<MixCue["state"], string> = {
  wait: "text-foreground/80",
  mix: "text-emerald-300",
  over: "text-red-300",
  end: "text-foreground/80",
};

function cueText(cue: MixCue): { lead: string; time: string } {
  switch (cue.state) {
    case "wait":
      return { lead: "Start the mix in", time: formatDuration(cue.ms) };
    case "mix":
      return { lead: "Mix now ·", time: `${formatDuration(cue.ms)} left` };
    case "over":
      return { lead: "Past the planned end by", time: formatDuration(cue.ms) };
    case "end":
      return { lead: "Last track · ends in", time: formatDuration(cue.ms) };
  }
}

/** Now playing at booth size: cover, title, artist, BPM (tap to check it — and line the visuals' beat up) and key, the track's progress with the mix cue on it. */
export function NowPlaying({ track, elapsedMs, cue, onTaps }: { track: PerformTrack | null; elapsedMs: number; cue: MixCue | null; onTaps?: (taps: readonly number[]) => void }) {
  const backdrop = artworkBackdrop(track?.image, { blur: 40, opacity: 0.18 });
  return (
    <section aria-labelledby="now-playing-label" className={cn(CARD, backdrop.className)} style={{ ...cohesiveSurfaceStyle(), ...backdrop.style }}>
      <div className="flex items-center justify-between gap-2">
        <p id="now-playing-label" className={cn(EYEBROW_CLASS, "text-xs text-foreground/70")}>
          Now playing
        </p>
        {track && <TrackMarkMenu track={markInput(track)} context="perform" className="-my-1.5 size-10" />}
      </div>
      {track ? (
        <>
          <div className="flex min-w-0 items-start gap-4 md:gap-6">
            <Artwork src={track.image} className="size-24 rounded-xl md:size-44 xl:size-56" />
            <div className="flex min-w-0 flex-1 flex-col gap-3 md:gap-4">
              <div className="min-w-0">
                <h2 className="line-clamp-2 text-3xl font-bold leading-tight tracking-tight text-foreground md:text-5xl xl:text-6xl" data-testid="now-playing-title">
                  {track.name}
                </h2>
                <p className="mt-1 truncate text-lg text-foreground/75 md:text-2xl xl:text-3xl">{track.artist}</p>
              </div>
              <Readings track={track} size="lg" onTaps={onTaps} />
            </div>
          </div>
          {cue && <TrackProgress elapsedMs={elapsedMs} cue={cue} />}
        </>
      ) : (
        <div className="flex flex-col gap-1 py-6">
          <p className="text-3xl font-bold tracking-tight text-foreground md:text-5xl">Ready when you are</p>
          <p className="text-base text-foreground/70 md:text-lg">Press Start set (or Space) as the first track goes out.</p>
        </div>
      )}
    </section>
  );
}

function TrackProgress({ elapsedMs, cue }: { elapsedMs: number; cue: MixCue }) {
  const { lead, time } = cueText(cue);
  const pct = (ms: number) => `${Math.min(100, (ms / cue.durationMs) * 100)}%`;
  return (
    <div className="mt-auto flex flex-col gap-2" data-testid="mix-cue" data-cue={cue.state}>
      <div className="relative h-3 rounded-full bg-white/10">
        <div className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#a855f7] to-[#3b82f6]" style={{ width: pct(elapsedMs) }} />
        {cue.state !== "end" && (
          <div className="absolute -inset-y-1 w-1 -translate-x-1/2 rounded-full bg-emerald-300" style={{ left: pct(cue.cueAtMs) }} title="Mix cue" />
        )}
      </div>
      <div className="flex items-baseline justify-between gap-3 font-mono text-sm tabular-nums text-foreground/70">
        <span>{formatDuration(elapsedMs)}</span>
        <p className={cn("flex items-baseline gap-2 font-sans text-lg font-semibold md:text-2xl", CUE_TONE[cue.state])} aria-live="polite">
          <span>{lead}</span>
          <span className="font-mono text-2xl tabular-nums md:text-3xl">{time}</span>
        </p>
        <span>{formatDuration(cue.durationMs)}</span>
      </div>
      {cue.state !== "end" && cue.bars > 0 && <p className="text-right text-xs text-foreground/55">{cue.bars}-bar blend</p>}
    </div>
  );
}

/** Up next with its mix badge from now playing, the key-shift advice (Phase 11's `KeyShiftNote`) when the keys clash, and what follows. */
export function UpNext({
  playing,
  track,
  then,
  onSkip,
}: {
  playing: PerformTrack | null;
  track: PerformTrack | null;
  then: PerformTrack | null;
  onSkip: () => void;
}) {
  const shift = playing && track ? transitionKeyShift(playing, track) : null;
  return (
    <section aria-labelledby="up-next-label" className={cn(CARD, "flex-1")} style={cohesiveSurfaceStyle()}>
      <div className="flex items-center justify-between gap-2">
        <p id="up-next-label" className={cn(EYEBROW_CLASS, "text-xs text-foreground/70")}>
          Up next
        </p>
        {track && (
          <div className="-my-1.5 flex items-center gap-1">
            <TrackMarkMenu track={markInput(track)} context="perform" className="size-10" />
            <button type="button" onClick={onSkip} className={cn(SECONDARY_BUTTON_CLASS, "px-2.5 py-1 text-xs")} style={cohesiveSurfaceStyle()}>
              <SkipForward className="size-3.5" />
              Skip it
            </button>
          </div>
        )}
      </div>
      {track ? (
        <>
          <div className="flex min-w-0 items-start gap-4">
            <Artwork src={track.image} className="size-16 rounded-lg md:size-20" />
            <div className="min-w-0 flex-1">
              <h3 className="line-clamp-2 text-2xl font-bold leading-tight tracking-tight text-foreground md:text-3xl" data-testid="up-next-title">
                {track.name}
              </h3>
              <p className="mt-0.5 truncate text-base text-foreground/75 md:text-xl">{track.artist}</p>
            </div>
          </div>
          <Readings track={track} size="md" />
          {playing && <TransitionBadge from={playing} to={track} variant="large" />}
          {shift && <KeyShiftNote from={shift.from} shift={shift.shift} track={track.name} className="text-sm md:text-base" />}
          {then && (
            <p className="mt-auto truncate border-t border-white/10 pt-3 text-sm text-foreground/65 md:text-base">
              Then <span className="font-medium text-foreground/85">{then.name}</span> · {then.artist}
            </p>
          )}
        </>
      ) : (
        <p className="py-6 text-xl font-semibold text-foreground/80">That’s the last track. Bring it home.</p>
      )}
    </section>
  );
}
