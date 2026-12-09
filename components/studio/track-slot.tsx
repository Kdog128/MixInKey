"use client";

import { useId, useRef, useState } from "react";
import { AudioLines, Loader2, Pause, Play, Scissors, Upload, X } from "lucide-react";
import { Waveform } from "@/components/studio/waveform";
import { STEM_NAMES, type StemName } from "@/lib/studio/separation";
import { STEM_MODEL } from "@/lib/studio/separator";
import type { Preview } from "@/lib/studio/use-preview";
import type { StudioDeck, StudioTrack } from "@/lib/studio/use-studio-track";
import { COHESIVE_INNER_CARD_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

export const STEM_LABEL: Record<StemName, string> = {
  vocals: "Vocals",
  drums: "Drums",
  bass: "Bass",
  other: "Other",
};

const formatTime = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** A Studio deck: pick a file, see its BPM/key, split it into stems, preview them. */
export function TrackSlot({
  deck,
  label,
  role,
  color,
  preview,
}: {
  deck: StudioDeck;
  label: string;
  role: string;
  color: string;
  preview: Preview;
}) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const { track } = deck;

  const pick = (files: FileList | null) => {
    const file = files?.[0];
    if (file) void deck.load(file);
  };

  return (
    <section
      aria-label={`${label}: ${role}`}
      className={cn(COHESIVE_INNER_CARD_CLASS, "flex min-w-0 flex-col gap-3 p-4")}
      style={cohesiveSurfaceStyle()}
    >
      <div className="flex items-center gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-widest" style={{ color }}>
          {label}
        </span>
        <span className="text-xs text-muted-foreground">{role}</span>
        {track && (
          <button
            type="button"
            onClick={deck.clear}
            aria-label={`Remove ${label}`}
            className="ml-auto rounded-md p-1 text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
          >
            <X className="size-4" />
          </button>
        )}
      </div>

      <input
        ref={input}
        id={inputId}
        type="file"
        accept="audio/*,.wav,.aif,.aiff,.flac,.mp3,.m4a"
        className="sr-only"
        onChange={(e) => {
          pick(e.target.files);
          e.target.value = "";
        }}
      />

      {!track ? (
        <label
          htmlFor={inputId}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            pick(e.dataTransfer.files);
          }}
          className={cn(
            "flex min-h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-4 py-6 text-center transition-colors",
            dragging ? "border-[#a855f7]/60 bg-[#a855f7]/10" : "border-border hover:border-[#a855f7]/40 hover:bg-white/[0.02]"
          )}
        >
          {deck.loading ? (
            <Loader2 className="size-5 animate-spin text-[#a855f7]" />
          ) : (
            <Upload className="size-5 text-muted-foreground" />
          )}
          <span className="text-sm font-medium text-foreground">
            {deck.loading ? "Reading file…" : "Drop a track or choose a file"}
          </span>
          <span className="text-[11px] text-muted-foreground">WAV, AIFF, FLAC or MP3 you own</span>
        </label>
      ) : (
        <TrackDetails track={track} deck={deck} color={color} preview={preview} label={label} />
      )}
      {deck.error && <p className="text-xs text-red-400">{deck.error}</p>}
    </section>
  );
}

function TrackDetails({
  track,
  deck,
  color,
  preview,
  label,
}: {
  track: StudioTrack;
  deck: StudioDeck;
  color: string;
  preview: Preview;
  label: string;
}) {
  const { separation } = track;
  const full = `${label}:full`;
  return (
    <>
      <div className="flex min-w-0 items-start gap-2">
        <button
          type="button"
          onClick={() => preview.toggle(full, track.audio, track.audio.sampleRate)}
          aria-label={preview.playing === full ? `Stop ${track.title}` : `Play ${track.title}`}
          className="mt-0.5 flex size-8 flex-shrink-0 items-center justify-center rounded-full border border-border text-foreground transition-colors hover:border-[#a855f7]/40 hover:bg-[#a855f7]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
        >
          {preview.playing === full ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground" title={track.fileName}>
            {track.title}
          </p>
          <p className="truncate text-xs text-muted-foreground">{track.artist || "Unknown artist"}</p>
        </div>
        <div className="flex flex-shrink-0 flex-col items-end gap-1 text-xs">
          <span className="font-mono text-muted-foreground">{formatTime(track.duration)}</span>
          {track.analysis === "running" ? (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <Loader2 className="size-3 animate-spin" /> BPM/key
            </span>
          ) : (
            <span className="font-mono text-foreground">
              {track.bpm ?? "—"} BPM · {track.camelot?.label ?? "—"}
            </span>
          )}
        </div>
      </div>

      <Waveform audio={track.audio} color={`${color}b3`} />

      {separation.status === "idle" && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void deck.separate()}
            className="inline-flex items-center gap-2 rounded-lg border border-[#a855f7]/30 bg-[#a855f7]/10 px-3 py-1.5 text-xs font-semibold text-[#c084fc] transition-[colors,box-shadow,border-color] hover:border-[#a855f7]/50 hover:bg-[#a855f7]/20 hover:shadow-[0_0_16px_rgba(168,85,247,0.4)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
          >
            <Scissors className="size-3.5" />
            Split stems
          </button>
          <span className="text-[11px] text-muted-foreground">
            First time downloads the {STEM_MODEL.megabytes} MB model, then it&apos;s cached.
          </span>
        </div>
      )}

      {separation.status === "running" && <SeparationProgressBar state={separation} />}

      {separation.status === "error" && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-red-400">{separation.message}</span>
          <button type="button" onClick={() => void deck.separate()} className="font-medium text-[#c084fc] hover:underline">
            Try again
          </button>
        </div>
      )}

      {track.stems && separation.status === "done" && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-1.5">
            {STEM_NAMES.map((name) => {
              const key = `${label}:${name}`;
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => preview.toggle(key, track.stems![name], track.audio.sampleRate)}
                  aria-pressed={preview.playing === key}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
                    preview.playing === key
                      ? "border-[#a855f7]/50 bg-[#a855f7]/15 text-[#c084fc]"
                      : "border-border text-muted-foreground hover:border-[#a855f7]/40 hover:text-foreground"
                  )}
                >
                  {preview.playing === key ? <Pause className="size-3" /> : <AudioLines className="size-3" />}
                  {STEM_LABEL[name]}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-muted-foreground">
            {separation.source === "cache"
              ? "Stems from this browser's cache."
              : `Split in ${(separation.ms / 1000).toFixed(1)} s on ${separation.source === "webgpu" ? "WebGPU" : "WASM (CPU)"}.`}
          </p>
        </div>
      )}
    </>
  );
}

function SeparationProgressBar({ state }: { state: Extract<StudioTrack["separation"], { status: "running" }> }) {
  const p = state.progress;
  const fraction =
    p?.phase === "download" ? (p.total ? p.done / p.total : 0) : p?.phase === "separate" ? p.done / p.total : 0;
  const text =
    p == null
      ? "Starting…"
      : p.phase === "download"
        ? `Downloading the stem model… ${Math.round(fraction * 100)}%`
        : p.phase === "load"
          ? `Loading the model on ${p.backend === "webgpu" ? "WebGPU" : "WASM (CPU)"}…`
          : `Separating… part ${p.done} of ${p.total}`;
  return (
    <div className="flex flex-col gap-1.5" role="status" aria-live="polite">
      <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full rounded-full bg-gradient-to-r from-[#a855f7] to-[#3b82f6] transition-[width] duration-300"
          style={{ width: `${Math.max(4, fraction * 100)}%` }}
        />
      </div>
      <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Loader2 className="size-3 animate-spin" />
        {text}
      </p>
    </div>
  );
}
