"use client";

import { Download, Loader2, Pause, Play, Scissors, X } from "lucide-react";
import { useState } from "react";
import { STUDIO_BUTTON_CLASS } from "@/components/studio/mashup-editor";
import { arrange, arrangedBars, describeEdit, radioToExtended, rollIntoDrop, type EditOp } from "@/lib/studio/edits";
import { barSeconds } from "@/lib/studio/grid";
import { exportFileName } from "@/lib/studio/naming";
import { downloadWav, renderEdit } from "@/lib/studio/render";
import type { Preview } from "@/lib/studio/use-preview";
import type { StudioTrack } from "@/lib/studio/use-studio-track";
import type { TrackAnalysis } from "@/lib/studio/use-track-analysis";
import { COHESIVE_INNER_CARD_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

export interface EditDeck {
  key: "a" | "b";
  label: string;
  color: string;
  track: StudioTrack;
  analysis: TrackAnalysis;
}

const DRUMS_COLOR = "#f59e0b";
const formatTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

/** Re-edit one deck: extend intro/outro, drum-only intro, radio → extended, cut a breakdown, roll into the drop, echo out. */
export function ReEditPanel({
  decks,
  ops,
  onOpsChange,
  preview,
}: {
  decks: EditDeck[];
  ops: Record<"a" | "b", EditOp[]>;
  onOpsChange: (key: "a" | "b", ops: EditOp[]) => void;
  preview: Preview;
}) {
  const [selected, setSelected] = useState<"a" | "b">(decks[0].key);
  const [busy, setBusy] = useState<"preview" | "export" | null>(null);
  const deck = decks.find((d) => d.key === selected) ?? decks[0];
  const { track, analysis } = deck;
  const list = ops[deck.key];
  const segments = arrange(analysis.bars, list);
  const total = arrangedBars(segments);
  const bar = barSeconds(analysis.grid.bpm);
  const hasStems = Boolean(track.stems);
  const firstDrums = analysis.sections.find((s) => s.drums)?.start ?? 0;
  const breakdown = analysis.sections.find((s) => s.label === "breakdown" && s.bars > 8);
  const drop = analysis.sections.find((s) => s.label === "drop" && s.start >= 2);
  const outro = analysis.sections.find((s) => s.label === "outro");
  const echoBar = Math.max(0, (outro?.start ?? analysis.bars) - 1);
  const echoVocal = hasStems && Boolean(analysis.sections.find((s) => echoBar >= s.start && echoBar < s.start + s.bars)?.vocals);
  const add = (op: EditOp) => onOpsChange(deck.key, [...list, op]);
  const playKey = `edit:${deck.key}`;

  const render = () =>
    renderEdit(segments, track.audio, track.stems, analysis.grid, track.audio.sampleRate);

  async function handlePreview() {
    if (preview.playing === playKey) return preview.stop();
    setBusy("preview");
    try {
      preview.play(playKey, render(), track.audio.sampleRate);
    } finally {
      setBusy(null);
    }
  }

  function handleExport() {
    setBusy("export");
    try {
      const kind = list.length ? "Extended Edit" : "Edit";
      downloadWav(
        render(),
        track.audio.sampleRate,
        exportFileName({ artist: track.artist, title: track.title, kind, bpm: track.bpm, key: track.camelot?.label ?? null }),
        { title: `${track.title} (${kind})`, artist: track.artist, comment: list.map(describeEdit).join("; ") }
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-label="Re-edit" className={cn(COHESIVE_INNER_CARD_CLASS, "flex min-w-0 flex-col gap-4 p-4")} style={cohesiveSurfaceStyle()}>
      <div className="flex flex-wrap items-start gap-2.5">
        <Scissors className="mt-0.5 size-5 flex-shrink-0 text-[#a855f7]" />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold tracking-wide text-foreground">Re-edit</h3>
          <p className="mt-0.5 text-[11px] text-muted-foreground/80">Longer intros and outros to mix on, cut breakdowns. On the bar grid.</p>
        </div>
        {decks.length > 1 && (
          <div role="tablist" aria-label="Track to edit" className="flex rounded-lg border border-border p-0.5">
            {decks.map((d) => (
              <button
                key={d.key}
                type="button"
                role="tab"
                aria-selected={d.key === deck.key}
                onClick={() => setSelected(d.key)}
                className={cn("rounded-md px-2.5 py-1 text-xs font-semibold transition-colors", d.key === deck.key ? "bg-white/10" : "text-muted-foreground hover:text-foreground")}
                style={d.key === deck.key ? { color: d.color } : undefined}
              >
                {d.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" className={STUDIO_BUTTON_CLASS} style={cohesiveSurfaceStyle()} onClick={() => add({ kind: "extend-intro", bars: 16 })}>
          Intro +16
        </button>
        <button type="button" className={STUDIO_BUTTON_CLASS} style={cohesiveSurfaceStyle()} onClick={() => add({ kind: "extend-outro", bars: 16 })}>
          Outro +16
        </button>
        <button
          type="button"
          className={STUDIO_BUTTON_CLASS}
          style={cohesiveSurfaceStyle()}
          disabled={!hasStems}
          title={hasStems ? undefined : "Split stems first"}
          onClick={() => add({ kind: "drum-intro", bars: 16, from: firstDrums })}
        >
          Drum-only intro 16
        </button>
        <button
          type="button"
          className={STUDIO_BUTTON_CLASS}
          style={cohesiveSurfaceStyle()}
          disabled={!hasStems}
          title={hasStems ? undefined : "Split stems first"}
          onClick={() => onOpsChange(deck.key, [...list, ...radioToExtended(firstDrums)])}
        >
          Radio → extended
        </button>
        {breakdown && (
          <button
            type="button"
            className={STUDIO_BUTTON_CLASS}
            style={cohesiveSurfaceStyle()}
            onClick={() => add({ kind: "cut", from: breakdown.start + 8, to: breakdown.start + breakdown.bars })}
          >
            Breakdown → 8 bars
          </button>
        )}
        {drop && (
          <button
            type="button"
            className={STUDIO_BUTTON_CLASS}
            style={cohesiveSurfaceStyle()}
            title={`Quantized loop roll on bars ${drop.start - 1}–${drop.start}: 1-beat then ½-beat slices`}
            onClick={() => onOpsChange(deck.key, [...list, ...rollIntoDrop(drop.start)])}
          >
            Roll into the drop
          </button>
        )}
        <button
          type="button"
          className={STUDIO_BUTTON_CLASS}
          style={cohesiveSurfaceStyle()}
          title={`End after bar ${echoBar + 1} with a 2-bar echo tail`}
          onClick={() => add({ kind: "echo-out", bar: echoBar, source: echoVocal ? "vocals" : "mix" })}
        >
          {echoVocal ? "Vocal echo-out" : "Echo-out"} ending
        </button>
      </div>
      {!hasStems && <p className="-mt-2 text-[11px] text-muted-foreground">Drum-only intros need this track&apos;s stems.</p>}

      {list.length > 0 && (
        <ol className="flex flex-wrap gap-1.5" aria-label="Edits, in order">
          {list.map((op, i) => (
            <li key={i} className="inline-flex items-center gap-1 rounded-full border border-border py-0.5 pl-2.5 pr-1 text-[11px]">
              {describeEdit(op)}
              <button
                type="button"
                aria-label={`Remove: ${describeEdit(op)}`}
                onClick={() => onOpsChange(deck.key, list.filter((_, j) => j !== i))}
                className="rounded-full p-0.5 text-muted-foreground hover:bg-white/10 hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ol>
      )}

      <div className="flex flex-col gap-1.5">
        <div className="flex h-6 overflow-hidden rounded-md border border-border" aria-label="Arrangement">
          {segments.flatMap((s, i) => {
            const color = `${s.source === "drums" ? DRUMS_COLOR : deck.color}${i % 2 ? "66" : "99"}`;
            const blocks = [
              <span
                key={i}
                title={`${s.source === "drums" ? "Drums" : "Track"} bars ${s.from + 1}–${s.from + s.bars}${s.roll ? " (loop roll)" : ""}`}
                className="h-full border-r border-black/40 last:border-r-0"
                style={{
                  width: `${(s.bars / total) * 100}%`,
                  background: s.roll
                    ? `repeating-linear-gradient(135deg, ${color} 0 4px, transparent 4px 7px)`
                    : color,
                }}
              />,
            ];
            if (s.echo) {
              blocks.push(
                <span
                  key={`${i}-echo`}
                  title={`Echo tail, ${s.echo.bars} bars`}
                  className="h-full"
                  style={{ width: `${(s.echo.bars / total) * 100}%`, background: `linear-gradient(90deg, ${color}, transparent)` }}
                />
              );
            }
            return blocks;
          })}
        </div>
        <p className="font-mono text-[11px] text-muted-foreground">
          {analysis.bars} → {total} bars · {formatTime(analysis.bars * bar)} → {formatTime(total * bar)}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-border/50 pt-3">
        <button type="button" onClick={() => void handlePreview()} disabled={busy != null} className={STUDIO_BUTTON_CLASS} style={cohesiveSurfaceStyle()}>
          {busy === "preview" ? <Loader2 className="size-3.5 animate-spin" /> : preview.playing === playKey ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
          {preview.playing === playKey ? "Stop" : "Preview from the top"}
        </button>
        <button type="button" onClick={handleExport} disabled={busy != null} className={STUDIO_BUTTON_CLASS} style={cohesiveSurfaceStyle()}>
          <Download className="size-3.5" />
          Export WAV
        </button>
      </div>
    </section>
  );
}
