"use client";

import type { ReactNode } from "react";
import { AlertTriangle, ShieldCheck } from "lucide-react";
import { TapPad } from "@/components/tap-tempo";
import { AUDIO_STATUS_TEXT, useAudioInputs, type AudioStatus } from "@/components/visualizer/use-audio-source";
import { VISUALS_PLACEMENTS, type VisualsChoice } from "@/components/visualizer/use-perform-visuals";
import { AUDIO_SOURCE_LABELS, AUDIO_SOURCES, PRESET_IDS, PRESETS } from "@/lib/visualizer/settings";
import { EYEBROW_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const CARD = "rounded-xl border px-3 py-2.5 text-left transition-[colors,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50";
const ON = "border-[#a855f7]/70 bg-[#a855f7]/20 shadow-[0_0_20px_rgba(168,85,247,0.3)]";
const OFF = "border-border bg-zinc-950/60 hover:border-[#a855f7]/40 hover:bg-[#a855f7]/10";

const STATUS_TONE: Record<AudioStatus, string> = {
  clock: "text-foreground/70",
  starting: "text-foreground/70",
  on: "text-emerald-300",
  "needs-click": "text-amber-200",
  denied: "text-amber-200",
  unavailable: "text-amber-200",
  error: "text-red-300",
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5">
      <h3 className={EYEBROW_CLASS}>{title}</h3>
      {children}
    </section>
  );
}

/**
 * Perform mode's Visuals tab: where the visualizer shows here (panel,
 * background or off), the preset, the audio source in priority order (with
 * the input picker), a tap pad to line the beat up, and photosensitivity-safe
 * mode. `crowd` is the crowd screen's section.
 */
export function VisualsPanel({
  choice,
  onChange,
  audio,
  bpm,
  onTaps,
  crowd,
}: {
  choice: VisualsChoice;
  onChange: (patch: Partial<VisualsChoice>) => void;
  audio: { status: AudioStatus; label: string | null; detail: string | null; resume: () => void };
  bpm: number | null;
  onTaps: (taps: readonly number[]) => void;
  crowd: ReactNode;
}) {
  const inputs = useAudioInputs(choice.source === "mic", audio.status);
  return (
    <div className="flex flex-col gap-5">
      {crowd}

      <Section title="In Perform mode">
        <div role="radiogroup" aria-label="Show the visualizer" className="flex gap-1 rounded-lg border border-border p-1" style={cohesiveSurfaceStyle()}>
          {VISUALS_PLACEMENTS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={choice.placement === p.id}
              onClick={() => onChange({ placement: p.id })}
              className={cn(
                "flex-1 rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
                choice.placement === p.id && "bg-[#a855f7]/15 text-[#d8b4fe]"
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
      </Section>

      <Section title="Preset">
        <div role="radiogroup" aria-label="Preset" className="grid grid-cols-2 gap-2">
          {PRESET_IDS.map((id) => (
            <button key={id} type="button" role="radio" aria-checked={choice.preset === id} onClick={() => onChange({ preset: id })} title={PRESETS[id].hint} className={cn(CARD, choice.preset === id ? ON : OFF)}>
              <span className="block text-sm font-semibold text-foreground">{PRESETS[id].label}</span>
              <span className="mt-0.5 line-clamp-2 block text-[11px] leading-snug text-muted-foreground">{PRESETS[id].hint}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Audio">
        <div role="radiogroup" aria-label="Audio source" className="flex flex-col gap-2">
          {AUDIO_SOURCES.map((id, i) => (
            <button key={id} type="button" role="radio" aria-checked={choice.source === id} onClick={() => onChange({ source: id })} className={cn(CARD, "flex items-start gap-3", choice.source === id ? ON : OFF)}>
              <span className="mt-0.5 font-mono text-xs text-muted-foreground">{i + 1}</span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-foreground">{AUDIO_SOURCE_LABELS[id].label}</span>
                <span className="block text-[11px] leading-snug text-muted-foreground">{AUDIO_SOURCE_LABELS[id].hint}</span>
              </span>
            </button>
          ))}
        </div>
        {choice.source === "mic" && (
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Input
            <select
              value={choice.deviceId ?? ""}
              onChange={(e) => onChange({ deviceId: e.target.value || null })}
              className="h-9 rounded-lg border border-border bg-zinc-950 px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
            >
              <option value="">Default input</option>
              {inputs
                .filter((d) => d.id && d.id !== "default")
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
            </select>
          </label>
        )}
        <p className={cn("text-xs", STATUS_TONE[audio.status])} role="status" data-testid="audio-status" data-status={audio.status}>
          {AUDIO_STATUS_TEXT[audio.status]}
          {audio.status === "on" && audio.label ? ` · ${audio.label}` : ""}
          {audio.detail ? ` · ${audio.detail}` : ""}
          {audio.status === "needs-click" && (
            <button type="button" onClick={audio.resume} className="ml-2 font-semibold text-[#c084fc] hover:underline">
              Start audio
            </button>
          )}
        </p>
      </Section>

      <Section title="Line up the beat">
        <p className="-mt-1 text-xs text-muted-foreground">Tap along (or press T) and the visuals land on your taps. Steady taps set the tempo too.</p>
        <TapPad listed={bpm} onTaps={onTaps} />
      </Section>

      <Section title="Photosensitivity">
        <button
          type="button"
          role="switch"
          aria-checked={choice.safe}
          onClick={() => onChange({ safe: !choice.safe })}
          className={cn(CARD, "flex items-start gap-3", choice.safe ? "border-emerald-500/40 bg-emerald-500/10" : "border-amber-400/50 bg-amber-500/10")}
        >
          {choice.safe ? <ShieldCheck className="mt-0.5 size-4 flex-shrink-0 text-emerald-300" /> : <AlertTriangle className="mt-0.5 size-4 flex-shrink-0 text-amber-300" />}
          <span>
            <span className="block text-sm font-semibold text-foreground">Safe mode {choice.safe ? "on" : "off"}</span>
            <span className="block text-[11px] leading-snug text-muted-foreground">
              {choice.safe
                ? "Nothing on screen flashes more than 3 times a second, whatever the music does."
                : "Beats can flash faster than 3 times a second. Some people have seizures from flashing light: only turn this off when you know the room."}
            </span>
          </span>
        </button>
      </Section>
    </div>
  );
}
