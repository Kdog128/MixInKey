"use client";

import { useId, useRef, useState } from "react";
import { AudioLines, ChevronLeft, ChevronRight, Loader2, Pause, Play, Scissors, Upload, X } from "lucide-react";
import { Waveform } from "@/components/studio/waveform";
import { getCamelotKey, parseMusicalKeyString } from "@/lib/camelot";
import type { StemName } from "@/lib/studio/separation";
import { STEM_MODEL } from "@/lib/studio/separator";
import { playsDeck, type Preview } from "@/lib/studio/use-preview";
import type { StudioDeck, StudioTrack } from "@/lib/studio/use-studio-track";
import type { TrackAnalysis } from "@/lib/studio/use-track-analysis";
import { COHESIVE_INNER_CARD_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** Vocals first: it's the stem a DJ reaches for. */
const STEM_ORDER: StemName[] = ["vocals", "drums", "bass", "other"];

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
  analysis = null,
}: {
  deck: StudioDeck;
  label: string;
  role: string;
  color: string;
  preview: Preview;
  /** The deck's bar grid, once it has a BPM; lets the user move bar 1 by a beat. */
  analysis?: TrackAnalysis | null;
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
            onClick={() => {
              // The preview voice plays its own copy: stop this deck's track or stem before the deck forgets it.
              if (playsDeck(preview.playing, label)) preview.stop();
              deck.clear();
            }}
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
        className="peer sr-only"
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
            "flex min-h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-4 py-6 text-center transition-colors peer-focus-visible:focus-ring",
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
        <TrackDetails track={track} deck={deck} color={color} preview={preview} label={label} analysis={analysis} />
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
  analysis,
}: {
  track: StudioTrack;
  deck: StudioDeck;
  color: string;
  preview: Preview;
  label: string;
  analysis: TrackAnalysis | null;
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
            <BpmKeyEditor track={track} deck={deck} />
          )}
        </div>
      </div>

      <Waveform audio={track.audio} color={`${color}b3`} />

      {analysis && (
        <div className="-mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
          <span>
            Bar 1 at <span className="font-mono">{analysis.grid.offset.toFixed(2)} s</span>
          </span>
          <button
            type="button"
            aria-label="Move bar 1 a beat earlier"
            onClick={() => analysis.shiftBeats(-1)}
            className="rounded p-0.5 hover:bg-white/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
          >
            <ChevronLeft className="size-3" />
          </button>
          <button
            type="button"
            aria-label="Move bar 1 a beat later"
            onClick={() => analysis.shiftBeats(1)}
            className="rounded p-0.5 hover:bg-white/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
          >
            <ChevronRight className="size-3" />
          </button>
          <span className="ml-1">{analysis.bars} bars</span>
        </div>
      )}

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
            {STEM_ORDER.map((name) => {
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

const CAMELOT_KEYS = Array.from({ length: 24 }, (_, i) => `${(i % 12) + 1}${i < 12 ? "A" : "B"}`);

/** The detected BPM and key, editable when detection got them wrong. */
function BpmKeyEditor({ track, deck }: { track: StudioTrack; deck: StudioDeck }) {
  const [editing, setEditing] = useState(false);
  const [bpm, setBpm] = useState("");
  const [key, setKey] = useState("");
  const label = `${track.bpm ?? "—"} BPM · ${track.camelot?.label ?? "—"}`;

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => {
          setBpm(track.bpm ? String(track.bpm) : "");
          setKey(track.camelot?.label ?? "8A");
          setEditing(true);
        }}
        title={track.analysis === "failed" ? "Detection failed. Set BPM and key." : "Detected. Click to correct."}
        aria-label={`${label}. Edit BPM and key`}
        className="rounded-md px-1 font-mono text-foreground underline decoration-dotted decoration-muted-foreground/60 underline-offset-4 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
      >
        {label}
      </button>
    );
  }

  return (
    <form
      className="flex items-center gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        const value = Number(bpm);
        deck.correct({
          bpm: value >= 40 && value <= 250 ? Math.round(value * 10) / 10 : track.bpm,
          camelot: parseMusicalKeyString(key) ?? track.camelot ?? getCamelotKey(9, 0),
        });
        setEditing(false);
      }}
    >
      <input
        aria-label="BPM"
        inputMode="decimal"
        value={bpm}
        onChange={(e) => setBpm(e.target.value)}
        className="w-14 rounded-md border border-border bg-transparent px-1.5 py-0.5 font-mono text-xs"
        autoFocus
      />
      <select aria-label="Key" value={key} onChange={(e) => setKey(e.target.value)} className="rounded-md border border-border bg-zinc-950 px-1 py-0.5 font-mono text-xs">
        {CAMELOT_KEYS.map((k) => (
          <option key={k}>{k}</option>
        ))}
      </select>
      <button type="submit" className="rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-[#c084fc] hover:bg-[#a855f7]/15">
        Set
      </button>
    </form>
  );
}
