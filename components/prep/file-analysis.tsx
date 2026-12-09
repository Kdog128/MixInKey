"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import { Check, FileAudio, Loader2, X } from "lucide-react";
import { CamelotBadge } from "@/components/mix-badges";
import { analyzeFile, type FileAnalysis, type FileAnalysisStage } from "@/lib/essentia-client";
import { cn } from "@/lib/utils";

const STAGE_LABEL: Record<FileAnalysisStage, string> = {
  reading: "Reading your file",
  decoding: "Decoding the audio",
  loading: "Loading Essentia",
  tempo: "Finding the tempo",
  key: "Finding the key",
  done: "Done",
};

type State =
  | { kind: "idle"; error: string | null }
  | { kind: "analysing"; name: string; stage: FileAnalysisStage; fraction: number }
  | { kind: "result"; name: string; result: FileAnalysis }
  | { kind: "saving"; result: FileAnalysis }
  | { kind: "saved"; result: FileAnalysis };

const fmtBpm = (bpm: number) => (Number.isInteger(bpm) ? String(bpm) : bpm.toFixed(1));

const LINK_CLASS = "inline-flex items-center gap-1 text-[11px] font-medium text-[#c084fc] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50";

/**
 * "Analyse your file" for one track: the DJ picks or drops their own copy,
 * Essentia reads its BPM and key in a Web Worker (progress shown; the file
 * never leaves the browser), and the result is offered to replace the
 * listed reading — only when the DJ confirms (`onConfirm`).
 */
export function FileAnalysisControl({
  title,
  listed,
  onConfirm,
}: {
  title: string;
  /** What the track has now, e.g. "122 BPM · 9A", or null when it has neither. */
  listed: { bpm: number | null; camelot: string | null };
  onConfirm: (result: FileAnalysis) => Promise<void>;
}) {
  const [state, setState] = useState<State>({ kind: "idle", error: null });
  const [dragging, setDragging] = useState(false);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  async function analyse(file: File) {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setState({ kind: "analysing", name: file.name, stage: "reading", fraction: 0 });
    try {
      const result = await analyzeFile(file, ({ stage, fraction }) => setState({ kind: "analysing", name: file.name, stage, fraction }), controller.signal);
      setState({ kind: "result", name: file.name, result });
    } catch (err) {
      if (controller.signal.aborted) return setState({ kind: "idle", error: null });
      setState({ kind: "idle", error: err instanceof Error ? err.message : "Couldn't analyse that file." });
    }
  }

  async function confirm(result: FileAnalysis) {
    setState({ kind: "saving", result });
    try {
      await onConfirm(result);
      setState({ kind: "saved", result });
    } catch (err) {
      setState({ kind: "idle", error: err instanceof Error ? err.message : "Couldn't save the reading." });
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file && state.kind !== "analysing" && state.kind !== "saving") void analyse(file);
  };

  if (state.kind === "analysing") {
    return (
      <div className="flex flex-col gap-1.5" role="status" aria-label={`Analysing ${state.name}`}>
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="flex min-w-0 items-center gap-1.5 text-foreground/90">
            <Loader2 className="size-3 flex-shrink-0 animate-spin text-[#c084fc]" />
            <span className="truncate">
              {STAGE_LABEL[state.stage]}… <span className="text-muted-foreground">{Math.round(state.fraction * 100)}%</span>
            </span>
          </span>
          <button type="button" onClick={() => abort.current?.abort()} className={cn(LINK_CLASS, "text-muted-foreground")}>
            Cancel
          </button>
        </div>
        <div className="h-1 overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-gradient-to-r from-[#a855f7] to-[#3b82f6] transition-[width] duration-300" style={{ width: `${Math.round(state.fraction * 100)}%` }} />
        </div>
      </div>
    );
  }

  if (state.kind === "result" || state.kind === "saving") {
    const { result } = state;
    const same = listed.bpm != null && Math.abs(listed.bpm - result.bpm) < 0.6 && listed.camelot === result.camelot;
    return (
      <div className="flex flex-col gap-2 rounded-lg border border-[#a855f7]/30 bg-[#a855f7]/10 p-2.5" role="group" aria-label={`Your file's reading for ${title}`}>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-foreground">
          <span className="text-muted-foreground">Your file:</span>
          <span className="font-mono font-semibold tabular-nums">{fmtBpm(result.bpm)} BPM</span>
          <CamelotBadge label={result.camelot} />
          <span className="text-muted-foreground">({result.key})</span>
        </p>
        {same ? (
          <p className="text-[11px] text-emerald-300">Matches what&apos;s listed. Nothing to change.</p>
        ) : (
          <p className="text-[11px] text-muted-foreground">
            Replace the listed {listed.bpm != null ? `${fmtBpm(listed.bpm)} BPM` : "BPM (none)"}
            {" · "}
            {listed.camelot ?? "key (none)"} with your file&apos;s reading?
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {!same && (
            <button
              type="button"
              onClick={() => void confirm(result)}
              disabled={state.kind === "saving"}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#a855f7]/50 bg-[#a855f7]/25 px-2.5 py-1 text-[11px] font-semibold text-[#e9d5ff] transition-colors hover:bg-[#a855f7]/35 disabled:opacity-60"
            >
              {state.kind === "saving" ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
              Use {fmtBpm(result.bpm)} · {result.camelot}
            </button>
          )}
          <button
            type="button"
            onClick={() => setState({ kind: "idle", error: null })}
            disabled={state.kind === "saving"}
            className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground disabled:opacity-60"
          >
            <X className="size-3" />
            {same ? "Close" : "Keep listed"}
          </button>
        </div>
      </div>
    );
  }

  if (state.kind === "saved") {
    return (
      <p className="flex items-center gap-1.5 text-[11px] text-emerald-300" role="status">
        <Check className="size-3.5" />
        Saved {fmtBpm(state.result.bpm)} BPM · {state.result.camelot} from your file.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-md border border-dashed px-2.5 py-1 text-[11px] font-medium transition-colors focus-within:ring-2 focus-within:ring-[#a855f7]/50",
          dragging ? "border-[#a855f7] bg-[#a855f7]/20 text-[#e9d5ff]" : "border-[#a855f7]/40 text-[#c084fc] hover:border-[#a855f7]/70 hover:bg-[#a855f7]/10"
        )}
      >
        <FileAudio className="size-3.5" />
        Analyse your file
        <span className="hidden text-muted-foreground sm:inline">or drop it here</span>
        <input
          type="file"
          accept="audio/*,.mp3,.wav,.aif,.aiff,.m4a,.flac"
          className="sr-only"
          aria-label={`Audio file for ${title}`}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void analyse(file);
          }}
        />
      </label>
      {state.error && (
        <p role="alert" className="text-[11px] text-red-400">
          {state.error}
        </p>
      )}
    </div>
  );
}
