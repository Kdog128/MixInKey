"use client";

import { useEffect, useState } from "react";
import { Loader2, Pause, Play, SkipForward, Volume2 } from "lucide-react";
import { Artwork } from "@/components/artwork";
import { TransitionBadge } from "@/components/mix-badges";
import type { ChillStatus } from "@/components/chill-mode/use-chill-playback";
import type { PlaybackEngine } from "@/lib/chill/playback";
import type { PerformTrack } from "@/lib/perform/state";
import { formatDuration } from "@/lib/perform/timing";
import { ACCENT_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const GLASS = "rounded-2xl border border-white/10 bg-black/45 backdrop-blur-md";

/** Where the playing track is, read off the engine four times a second while it plays. */
function useProgress(engine: PlaybackEngine | null, status: ChillStatus, trackKey: string | null) {
  const [progress, setProgress] = useState({ atMs: 0, durationMs: 0, key: trackKey });
  useEffect(() => {
    if (!engine) return;
    const read = () => setProgress({ ...engine.position(), key: trackKey });
    const first = window.setTimeout(read, 0);
    const id = status === "playing" ? window.setInterval(read, 250) : undefined;
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [engine, status, trackKey]);
  return progress.key === trackKey ? progress : { atMs: 0, durationMs: 0 };
}

const STATUS_TEXT: Partial<Record<ChillStatus, string>> = {
  loading: "Loading the preview…",
  unavailable: "No preview for this one · moving on",
  paused: "Paused",
  ended: "Queue empty · the next track queued plays",
};

/**
 * Chill mode's now playing, for a room rather than a booth: the cover,
 * title and artist large, BPM and key, the blend from the last track (its
 * mix badge), the preview's progress, and Play/Pause and Skip.
 */
export function ChillNowPlaying({
  track,
  previous,
  engine,
  status,
  onToggle,
  onSkip,
  canSkip,
}: {
  track: PerformTrack;
  previous: PerformTrack | null;
  engine: PlaybackEngine | null;
  status: ChillStatus;
  onToggle: () => void;
  onSkip: () => void;
  canSkip: boolean;
}) {
  const { atMs, durationMs } = useProgress(engine, status, track.key);
  const share = durationMs > 0 ? Math.min(1, atMs / durationMs) : 0;
  const playing = status === "playing";
  return (
    <section aria-label="Now playing" className={cn(GLASS, "flex w-full flex-col gap-4 p-4 md:max-w-2xl md:p-5")} data-testid="chill-now-playing" data-status={status}>
      <div className="flex min-w-0 items-center gap-4 md:gap-5">
        <Artwork src={track.image} className="size-20 rounded-xl md:size-28" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-2xl font-bold tracking-tight text-foreground md:text-4xl" data-testid="chill-now-title">
            {track.name}
          </p>
          <p className="truncate text-base text-foreground/75 md:text-xl">{track.artist}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm text-foreground/70 md:text-base">
              {track.bpm != null ? `${Math.round(track.bpm)} BPM` : "— BPM"} · {track.camelot_label ?? "—"}
            </span>
            {previous && <TransitionBadge from={previous} to={track} variant="compact" />}
            {track.request && <span className="rounded-full border border-sky-400/40 bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-sky-200">Request{track.request.guest ? ` · ${track.request.guest}` : ""}</span>}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onToggle}
          disabled={status === "loading" || status === "unavailable" || status === "idle" || status === "ended"}
          aria-label={playing ? "Pause" : "Play"}
          className={cn(ACCENT_BUTTON_CLASS, "size-12 flex-shrink-0 rounded-full p-0 md:size-14")}
        >
          {status === "loading" ? <Loader2 className="size-5 animate-spin" /> : playing ? <Pause className="size-5" /> : <Play className="size-5" />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="h-1.5 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label="Preview progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
            <div className="h-full rounded-full bg-gradient-to-r from-[#a855f7] to-[#3b82f6] transition-[width] duration-200" style={{ width: `${share * 100}%` }} />
          </div>
          <p className="mt-1.5 flex justify-between font-mono text-xs text-foreground/60">
            <span>{STATUS_TEXT[status] ?? formatDuration(atMs)}</span>
            <span>{durationMs > 0 ? formatDuration(durationMs) : ""}</span>
          </p>
        </div>
        {/* aria-disabled, not disabled: a disabled button drops its focus to <body>, outside Chill mode's keys (Space, →). */}
        <button
          type="button"
          onClick={() => canSkip && onSkip()}
          aria-disabled={!canSkip}
          aria-label="Skip"
          title="Skip (→)"
          className={cn(
            SECONDARY_BUTTON_CLASS,
            "h-11 flex-shrink-0 border-white/15 bg-black/30 px-3 md:h-12 md:px-4",
            "aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:border-white/15 aria-disabled:hover:bg-black/30 aria-disabled:hover:text-inherit"
          )}
        >
          <SkipForward className="size-4" />
          <span className="hidden sm:inline" aria-hidden="true">
            Skip
          </span>
        </button>
      </div>
    </section>
  );
}

/** Before a track loads, or when the browser holds audio until a click. */
export function StartMusic({ onStart, label }: { onStart: () => void; label: string }) {
  return (
    <button type="button" onClick={onStart} className={cn(ACCENT_BUTTON_CLASS, "h-14 rounded-full border-[#a855f7]/60 bg-black/60 px-6 text-base backdrop-blur-md")}>
      <Volume2 className="size-5" />
      {label}
    </button>
  );
}
