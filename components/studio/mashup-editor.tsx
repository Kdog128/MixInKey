"use client";

import { useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Layers, Loader2, Minus, Pause, Play, Plus } from "lucide-react";
import { Waveform } from "@/components/studio/waveform";
import { getKeyCompatibility, getKeyCompatStyle } from "@/lib/camelot";
import { formatSemitones, shiftKey } from "@/lib/key-shift";
import { mixStereo } from "@/lib/studio/audio";
import { barToSeconds } from "@/lib/studio/grid";
import { tempoMatch, vocalKeyShift, vocalRegion, type Placement } from "@/lib/studio/mashup";
import { exportFileName } from "@/lib/studio/naming";
import { downloadWav, renderMashup } from "@/lib/studio/render";
import type { Section } from "@/lib/studio/structure";
import type { Preview } from "@/lib/studio/use-preview";
import type { StudioTrack } from "@/lib/studio/use-studio-track";
import type { TrackAnalysis } from "@/lib/studio/use-track-analysis";
import { COHESIVE_CONTROL_SURFACE_CLASS, COHESIVE_INNER_CARD_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

export const SECTION_COLOR: Record<Section["label"], string> = {
  intro: "#71717a",
  groove: "#22c55e",
  build: "#f59e0b",
  drop: "#a855f7",
  breakdown: "#0ea5e9",
  outro: "#71717a",
};

export const STUDIO_BUTTON_CLASS = cn(
  "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
  COHESIVE_CONTROL_SURFACE_CLASS,
  "hover:border-[#a855f7]/40 hover:bg-[#a855f7]/10 hover:text-[#c084fc]",
  "disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-border disabled:hover:bg-transparent disabled:hover:text-inherit",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
);

const PRIMARY_BUTTON_CLASS =
  "inline-flex items-center gap-2 rounded-lg border border-[#a855f7]/30 bg-[#a855f7]/10 px-3 py-1.5 text-xs font-semibold text-[#c084fc] transition-[colors,box-shadow,border-color] hover:border-[#a855f7]/50 hover:bg-[#a855f7]/20 hover:shadow-[0_0_16px_rgba(168,85,247,0.4)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50";

const db = (decibels: number) => 10 ** (decibels / 20);
const sectionOption = (s: Section) => `${s.label[0].toUpperCase()}${s.label.slice(1)} · bars ${s.start + 1}–${s.start + s.bars}`;

/**
 * The 2-lane mashup editor: A's vocal over B's instrumental, tempo- and
 * key-matched. Drag (or arrow-key) the vocal along B's bars, nudge it in
 * milliseconds, pick the sections, preview the loop and export.
 */
export function MashupEditor({
  a,
  b,
  analysisA,
  analysisB,
  placement,
  onPlacementChange,
  preview,
}: {
  a: StudioTrack;
  b: StudioTrack;
  analysisA: TrackAnalysis;
  analysisB: TrackAnalysis;
  placement: Placement;
  onPlacementChange: (placement: Placement) => void;
  preview: Preview;
}) {
  const sampleRate = b.audio.sampleRate;
  const tempo = tempoMatch(a.bpm!, b.bpm!);
  const autoShift = vocalKeyShift(a.camelot!, b.camelot!);
  const [semitones, setSemitones] = useState<number | null>(null);
  const shift = semitones ?? autoShift.semitones;
  const [vocalDb, setVocalDb] = useState(0);
  const [loop, setLoop] = useState<{ from: number; to: number } | null>(null);
  const [busy, setBusy] = useState<"preview" | "export" | null>(null);
  // The vocal lane's track: the clip is positioned in it, so dragging is measured against it too (not the whole lane with its label).
  const vocalTrack = useRef<HTMLDivElement>(null);

  const instrumental = useMemo(() => {
    const { drums, bass, other } = b.stems!;
    return mixStereo([drums, bass, other]);
  }, [b.stems]);
  const vocalSlice = useMemo(() => {
    const from = Math.round(barToSeconds(analysisA.grid, placement.vocalStart) * sampleRate);
    const to = Math.round(barToSeconds(analysisA.grid, placement.vocalStart + placement.bars) * sampleRate);
    return { from, to };
  }, [analysisA.grid, placement.vocalStart, placement.bars, sampleRate]);

  const bars = Math.max(1, analysisB.bars);
  const landed = vocalRegion(placement, tempo.mode, analysisB.grid, bars);
  const region = loop ?? landed;
  const pct = (bar: number) => `${(Math.max(0, Math.min(bars, bar)) / bars) * 100}%`;
  const set = (patch: Partial<Placement>) => onPlacementChange({ ...placement, ...patch });
  const clampLanding = (bar: number) => Math.max(0, Math.min(bars - 1, Math.round(bar)));

  const render = (withRegion: boolean) =>
    renderMashup({
      vocalStems: a.stems!,
      instrumentalStems: b.stems!,
      sampleRate,
      gridA: analysisA.grid,
      gridB: analysisB.grid,
      placement,
      rate: tempo.rate,
      semitones: shift,
      vocalGain: db(vocalDb),
      region: withRegion ? region : undefined,
    });

  async function handlePreview() {
    if (preview.playing === "mashup") return preview.stop();
    setBusy("preview");
    try {
      const audio = await render(true);
      preview.play("mashup", audio, sampleRate, { start: 0, end: audio.left.length / sampleRate });
    } finally {
      setBusy(null);
    }
  }

  async function handleExport() {
    setBusy("export");
    try {
      const audio = await render(false);
      const title = `${a.title} x ${b.title}`;
      downloadWav(audio, sampleRate, exportFileName({ artist: b.artist, title, kind: "Mashup", bpm: b.bpm, key: b.camelot?.label ?? null }), {
        title,
        artist: [a.artist, b.artist].filter(Boolean).join(" x "),
        comment: `MixInKey Studio mashup, ${b.bpm} BPM ${b.camelot?.label ?? ""}`.trim(),
      });
    } finally {
      setBusy(null);
    }
  }

  function startDrag(event: React.PointerEvent<HTMLDivElement>) {
    const el = vocalTrack.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const grab = (event.clientX - rect.left) / rect.width * bars - placement.landing;
    const move = (e: PointerEvent) => set({ landing: clampLanding((e.clientX - rect.left) / rect.width * bars - grab) });
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  const vocalSections = analysisA.sections.filter((s) => s.vocals);
  const shiftedKey = shiftKey(a.camelot!, shift);
  const keyStyle = getKeyCompatStyle(getKeyCompatibility(b.camelot!, shiftedKey).type);

  return (
    <section
      aria-label="Mashup"
      className={cn(COHESIVE_INNER_CARD_CLASS, "flex min-w-0 flex-col gap-4 p-4")}
      style={cohesiveSurfaceStyle()}
    >
      <div className="flex items-start gap-2.5">
        <Layers className="mt-0.5 size-5 flex-shrink-0 text-[#a855f7]" />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold tracking-wide text-foreground">Mashup</h3>
          <p className="mt-0.5 text-[11px] text-muted-foreground/80">A&apos;s vocal over B&apos;s instrumental, matched to B.</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-full border border-border px-2.5 py-1 font-mono">
          {a.bpm} → {b.bpm} BPM ({tempo.rate >= 1 ? "+" : "−"}
          {Math.abs((tempo.rate - 1) * 100).toFixed(1)}%{tempo.mode !== "straight" ? `, ${tempo.mode} time` : ""})
        </span>
        <span className="inline-flex items-center gap-1 rounded-full border px-1 py-0.5 font-mono" style={{ borderColor: keyStyle.border, color: keyStyle.color, backgroundColor: keyStyle.bg }}>
          <button type="button" aria-label="Shift the vocal down a semitone" onClick={() => setSemitones(shift - 1)} className="rounded-full p-0.5 hover:bg-white/10">
            <Minus className="size-3" />
          </button>
          {a.camelot!.label} → {shiftedKey.label} ({formatSemitones(shift)} st, formants kept)
          <button type="button" aria-label="Shift the vocal up a semitone" onClick={() => setSemitones(shift + 1)} className="rounded-full p-0.5 hover:bg-white/10">
            <Plus className="size-3" />
          </button>
        </span>
        {semitones != null && semitones !== autoShift.semitones && (
          <button type="button" onClick={() => setSemitones(null)} className="text-[11px] font-medium text-[#c084fc] hover:underline">
            Reset to {formatSemitones(autoShift.semitones)}
          </button>
        )}
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <label className="flex min-w-0 flex-col gap-1 text-[11px] font-medium text-muted-foreground">
          Vocal from A
          <select
            value={`${placement.vocalStart}:${placement.bars}`}
            onChange={(e) => {
              const [start, length] = e.target.value.split(":").map(Number);
              set({ vocalStart: start, bars: length });
            }}
            className={cn(STUDIO_BUTTON_CLASS, "w-full bg-transparent text-foreground")}
            style={cohesiveSurfaceStyle()}
          >
            {(vocalSections.length ? vocalSections : analysisA.sections).map((s) => (
              <option key={s.start} value={`${s.start}:${s.bars}`}>
                {sectionOption(s)}
              </option>
            ))}
            {!analysisA.sections.some((s) => s.start === placement.vocalStart && s.bars === placement.bars) && (
              <option value={`${placement.vocalStart}:${placement.bars}`}>
                Bars {placement.vocalStart + 1}–{placement.vocalStart + placement.bars}
              </option>
            )}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-[11px] font-medium text-muted-foreground">
          Lands on B
          <select
            value={analysisB.sections.some((s) => s.start === placement.landing) ? placement.landing : "custom"}
            onChange={(e) => e.target.value !== "custom" && set({ landing: Number(e.target.value) })}
            className={cn(STUDIO_BUTTON_CLASS, "w-full bg-transparent text-foreground")}
            style={cohesiveSurfaceStyle()}
          >
            {analysisB.sections.map((s) => (
              <option key={s.start} value={s.start}>
                {sectionOption(s)}
              </option>
            ))}
            {!analysisB.sections.some((s) => s.start === placement.landing) && (
              <option value="custom">Bar {placement.landing + 1}</option>
            )}
          </select>
        </label>
      </div>

      <div className="flex flex-col gap-1">
        <div className="relative h-5 text-[10px] text-muted-foreground" aria-hidden>
          {analysisB.sections.map((s) => (
            <span
              key={s.start}
              className="absolute top-0 h-1.5 rounded-full"
              style={{ left: pct(s.start), width: pct(s.bars), backgroundColor: `${SECTION_COLOR[s.label]}99` }}
            />
          ))}
          {Array.from({ length: Math.floor((bars - 1) / 8) + 1 }, (_, i) => i * 8).map((bar) => (
            <span key={bar} className="absolute top-2 -translate-x-1/2 font-mono first:translate-x-0" style={{ left: pct(bar) }}>
              {bar + 1}
            </span>
          ))}
        </div>
        <div className="relative flex flex-col gap-1.5 rounded-lg border border-border bg-black/30 p-1.5">
          <div
            className="pointer-events-none absolute inset-y-0 rounded-md bg-white/[0.06] ring-1 ring-white/10"
            style={{ left: pct(region.from), width: pct(region.to - region.from) }}
            aria-hidden
          />
          <div className="flex items-center gap-2">
            <span className="w-14 flex-shrink-0 text-[10px] font-semibold uppercase tracking-widest text-[#3b82f6]">B inst.</span>
            <Waveform audio={instrumental} color="#3b82f6b3" className="h-10" />
          </div>
          <div className="flex items-center gap-2">
            <span className="w-14 flex-shrink-0 text-[10px] font-semibold uppercase tracking-widest text-[#a855f7]">A vocal</span>
            <div ref={vocalTrack} className="relative h-10 flex-1">
              <div
                role="slider"
                tabIndex={0}
                aria-label="Where A's vocal lands on B"
                aria-valuemin={1}
                aria-valuemax={bars}
                aria-valuenow={placement.landing + 1}
                aria-valuetext={`Bar ${placement.landing + 1}`}
                onPointerDown={startDrag}
                onKeyDown={(e) => {
                  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                    e.preventDefault();
                    set({ landing: clampLanding(placement.landing + (e.key === "ArrowLeft" ? -1 : 1)) });
                  }
                }}
                className="absolute inset-y-0 cursor-grab touch-none overflow-hidden rounded-md border border-[#a855f7]/60 bg-[#a855f7]/15 active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/60"
                style={{ left: pct(placement.landing), width: pct(landed.to - landed.from) }}
              >
                <Waveform audio={a.stems!.vocals} start={vocalSlice.from} end={vocalSlice.to} color="#c084fc" className="h-10" />
              </div>
            </div>
          </div>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Drag the vocal, or focus it and use ← →. Lands on bar {placement.landing + 1}
          {placement.nudgeMs ? `, ${placement.nudgeMs > 0 ? "+" : "−"}${Math.abs(placement.nudgeMs)} ms` : ""}.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="inline-flex items-center gap-2">
          <span className="text-[11px] text-muted-foreground">Nudge</span>
          <button
            type="button"
            className={STUDIO_BUTTON_CLASS}
            style={cohesiveSurfaceStyle()}
            onClick={() => set({ nudgeMs: placement.nudgeMs - 10 })}
            aria-label="Nudge 10 milliseconds earlier"
          >
            <ChevronLeft className="size-3.5" />
            10 ms
          </button>
          <button
            type="button"
            className={STUDIO_BUTTON_CLASS}
            style={cohesiveSurfaceStyle()}
            onClick={() => set({ nudgeMs: placement.nudgeMs + 10 })}
            aria-label="Nudge 10 milliseconds later"
          >
            10 ms
            <ChevronRight className="size-3.5" />
          </button>
        </span>
        <span className="inline-flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-muted-foreground">Loop</span>
          <BarStepper label="Loop start" value={region.from} min={0} max={region.to - 1} onChange={(v) => setLoop({ ...region, from: v })} />
          <span className="text-[11px] text-muted-foreground">to</span>
          <BarStepper label="Loop end" value={region.to} min={region.from + 1} max={bars} onChange={(v) => setLoop({ ...region, to: v })} end />
          {loop && (
            <button type="button" onClick={() => setLoop(null)} className="text-[11px] font-medium text-[#c084fc] hover:underline">
              Follow the vocal
            </button>
          )}
        </span>
        <label className="flex items-center gap-2 text-[11px] text-muted-foreground sm:ml-auto">
          Vocal {vocalDb > 0 ? "+" : ""}
          {vocalDb} dB
          <input
            type="range"
            min={-12}
            max={6}
            step={1}
            value={vocalDb}
            onChange={(e) => setVocalDb(Number(e.target.value))}
            className="w-24 accent-[#a855f7]"
            aria-label="Vocal level"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-border/50 pt-3">
        <button type="button" onClick={() => void handlePreview()} disabled={busy != null} className={PRIMARY_BUTTON_CLASS}>
          {busy === "preview" ? <Loader2 className="size-3.5 animate-spin" /> : preview.playing === "mashup" ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
          {preview.playing === "mashup" ? "Stop" : `Preview bars ${region.from + 1}–${region.to}`}
        </button>
        <button type="button" onClick={() => void handleExport()} disabled={busy != null} className={STUDIO_BUTTON_CLASS} style={cohesiveSurfaceStyle()}>
          {busy === "export" ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
          Export WAV
        </button>
        <span className="text-[11px] text-muted-foreground">24-bit WAV, named with BPM and key, ready for Rekordbox.</span>
      </div>
    </section>
  );
}

function BarStepper({
  label,
  value,
  min,
  max,
  onChange,
  end = false,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  end?: boolean;
}) {
  return (
    <span className="inline-flex items-center rounded-lg border border-border text-xs" aria-label={label}>
      <button type="button" aria-label={`${label} earlier`} disabled={value <= min} onClick={() => onChange(value - 1)} className="px-1.5 py-1 text-muted-foreground hover:text-foreground disabled:opacity-40">
        <Minus className="size-3" />
      </button>
      <span className="min-w-9 text-center font-mono">{end ? value : value + 1}</span>
      <button type="button" aria-label={`${label} later`} disabled={value >= max} onClick={() => onChange(value + 1)} className="px-1.5 py-1 text-muted-foreground hover:text-foreground disabled:opacity-40">
        <Plus className="size-3" />
      </button>
    </span>
  );
}
