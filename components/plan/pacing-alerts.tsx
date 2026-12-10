"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { Popover } from "@base-ui/react/popover";
import { Activity, Clock, Flame, Gauge, KeyRound, Minus, Plus, SlidersHorizontal } from "lucide-react";
import { PHASE_COLORS, TONE_COLORS } from "@/lib/arc-colors";
import { DEFAULT_THRESHOLDS, THRESHOLD_LIMITS, pacingAlerts, parseThresholds, type GigTiming, type PacingAlert, type PacingKind, type PacingThresholds } from "@/lib/plan/pacing";
import type { SetlistTrack } from "@/lib/setlist";
import { COHESIVE_SURFACE_CLASS, EYEBROW_CLASS, SECONDARY_BUTTON_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** Per-visitor thresholds (this browser), shared live by every reader. */
export const PACING_THRESHOLDS_KEY = "mixinkey:pacing-thresholds";

const listeners = new Set<() => void>();
let cache: { raw: string | null; value: PacingThresholds } = { raw: null, value: DEFAULT_THRESHOLDS };

function readThresholds(): PacingThresholds {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(PACING_THRESHOLDS_KEY);
  } catch {
    // Storage blocked: defaults.
  }
  if (raw !== cache.raw) {
    let parsed: unknown = null;
    try {
      parsed = raw ? JSON.parse(raw) : null;
    } catch {
      parsed = null;
    }
    cache = { raw, value: parseThresholds(parsed) };
  }
  return cache.value;
}

function writeThresholds(value: PacingThresholds | null) {
  try {
    if (value) localStorage.setItem(PACING_THRESHOLDS_KEY, JSON.stringify(value));
    else localStorage.removeItem(PACING_THRESHOLDS_KEY);
  } catch {
    // Storage blocked: the change lasts until reload.
    cache = { raw: cache.raw, value: value ?? DEFAULT_THRESHOLDS };
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function usePacingThresholds(): [PacingThresholds, (next: PacingThresholds | null) => void] {
  const value = useSyncExternalStore(subscribe, readThresholds, () => DEFAULT_THRESHOLDS);
  return [value, useCallback((next: PacingThresholds | null) => writeThresholds(next), [])];
}

/** The colour language for each alert: red for the peak, amber for tempo, purple for keys, blue for the clock; green when all's well. Perform mode's live chips use it too. */
export const PACING_KINDS: Record<PacingKind, { color: string; icon: typeof Flame; label: string }> = {
  set: { color: PHASE_COLORS.peak, icon: Flame, label: "Set fatigue" },
  bpm: { color: TONE_COLORS.caution, icon: Gauge, label: "BPM fatigue" },
  key: { color: PHASE_COLORS.comedown, icon: KeyRound, label: "Key fatigue" },
  time: { color: PHASE_COLORS.building, icon: Clock, label: "Time" },
};

export const pacingColor = (alert: PacingAlert) => (alert.severity === "ok" ? TONE_COLORS.good : PACING_KINDS[alert.kind].color);

/**
 * Fatigue and pacing alerts under the Energy Arc (`lib/plan/pacing.ts`):
 * quiet chips — never pop-ups — in the colour language; a chip opens its
 * detail with "Show me" and the suggested fix. Thresholds live in a small
 * popover, remembered in this browser. Perform mode (Phase 5) reuses the chips.
 */
export function PacingAlerts({
  tracks,
  timing,
  onShow,
  onFix,
}: {
  tracks: readonly SetlistTrack[];
  timing: GigTiming | null;
  onShow: (from: number, to: number) => void;
  onFix: (alert: PacingAlert) => void;
}) {
  const [thresholds, setThresholds] = usePacingThresholds();
  const [openId, setOpenId] = useState<string | null>(null);
  const alerts = pacingAlerts(tracks, { thresholds, gig: timing });
  const open = alerts.find((a) => a.id === openId) ?? null;
  const warnings = alerts.filter((a) => a.severity === "warn").length;

  if (tracks.length < 2) return null;
  return (
    <section aria-label="Pacing" className="mt-4 flex flex-col gap-2 border-t border-border/50 pt-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={cn(EYEBROW_CLASS, "mr-1 inline-flex items-center gap-1.5")}>
          <Activity className="size-3.5" />
          Pacing
        </span>
        {warnings === 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-400" />
            No fatigue
          </span>
        )}
        {alerts.map((alert) => {
          const Icon = PACING_KINDS[alert.kind].icon;
          const active = alert.id === openId;
          return (
            <button
              key={alert.id}
              type="button"
              aria-expanded={active}
              aria-controls="pacing-detail"
              onClick={() => setOpenId(active ? null : alert.id)}
              title={`${PACING_KINDS[alert.kind].label}: ${alert.title}`}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium text-foreground/90 transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
                active ? "bg-white/10" : "bg-white/[0.03] hover:bg-white/[0.07]"
              )}
              style={{ borderColor: `${pacingColor(alert)}${active ? "aa" : "55"}` }}
              data-pacing={alert.kind}
            >
              <Icon className="size-3.5" style={{ color: pacingColor(alert) }} />
              {alert.title}
            </button>
          );
        })}
        <div className="ml-auto">
          <ThresholdsPopover value={thresholds} onChange={setThresholds} />
        </div>
      </div>
      {open && (
        <div id="pacing-detail" className="rounded-xl border px-3 py-2.5" style={{ ...cohesiveSurfaceStyle(), borderColor: `${pacingColor(open)}55` }}>
          <p className="text-xs font-semibold" style={{ color: pacingColor(open) }}>
            {PACING_KINDS[open.kind].label}
          </p>
          <p className="mt-0.5 text-sm leading-relaxed text-foreground/90">{open.detail}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => onShow(open.from, open.to)} className={cn(SECONDARY_BUTTON_CLASS, "px-2.5 py-1.5 text-xs")} style={cohesiveSurfaceStyle()}>
              Show me
            </button>
            {open.fix && (
              <button
                type="button"
                onClick={() => {
                  onFix(open);
                  // A move or reorder changes the set, so this alert may be gone; jump and gap fill keep it open.
                  if (open.fix?.kind === "move" || open.fix?.kind === "reorder") setOpenId(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
                style={{ borderColor: `${pacingColor(open)}77`, color: pacingColor(open) }}
              >
                {open.fix.label}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

const ROWS: { key: keyof PacingThresholds; label: string; unit: string }[] = [
  { key: "peakMinutes", label: "Set fatigue: at peak for more than", unit: "min" },
  { key: "bpmMinutes", label: "BPM fatigue: in one tempo band for more than", unit: "min" },
  { key: "bpmWindow", label: "Tempo band", unit: "± BPM" },
  { key: "keyMinutes", label: "Key fatigue: in one area of the wheel for more than", unit: "min" },
  { key: "keySpan", label: "Wheel area", unit: "steps" },
  { key: "peakToleranceMinutes", label: "Peak hour: on time within", unit: "min" },
];

function ThresholdsPopover({ value, onChange }: { value: PacingThresholds; onChange: (next: PacingThresholds | null) => void }) {
  const step = (key: keyof PacingThresholds, direction: 1 | -1) => onChange(parseThresholds({ ...value, [key]: value[key] + direction * THRESHOLD_LIMITS[key].step }));
  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label="Pacing thresholds"
        className={cn(
          "flex size-7 items-center justify-center rounded-lg border border-border/60 text-muted-foreground transition-colors",
          "hover:border-[#a855f7]/30 hover:text-[#c084fc] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
          "data-[popup-open]:border-[#a855f7]/40 data-[popup-open]:bg-[#a855f7]/15 data-[popup-open]:text-[#c084fc]",
          COHESIVE_SURFACE_CLASS
        )}
        style={cohesiveSurfaceStyle()}
      >
        <SlidersHorizontal className="size-3.5" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} align="end" collisionPadding={12} className="z-[250]">
          <Popover.Popup className="w-[min(20rem,calc(100vw-2rem))] rounded-xl border border-border bg-popover p-3.5 shadow-2xl outline-none">
            <Popover.Title className={EYEBROW_CLASS}>Pacing thresholds</Popover.Title>
            <Popover.Description className="mt-0.5 text-[11px] text-muted-foreground">Saved in this browser.</Popover.Description>
            <ul className="mt-3 flex flex-col gap-2.5">
              {ROWS.map(({ key, label, unit }) => (
                <li key={key} className="flex items-center justify-between gap-3">
                  <span className="text-xs leading-snug text-foreground/90">{label}</span>
                  <span className="flex flex-shrink-0 items-center gap-1">
                    <button type="button" aria-label={`Less: ${label}`} onClick={() => step(key, -1)} disabled={value[key] <= THRESHOLD_LIMITS[key].min} className="flex size-6 items-center justify-center rounded-md border border-border text-muted-foreground hover:text-foreground disabled:opacity-30">
                      <Minus className="size-3" />
                    </button>
                    <output className="w-14 text-center text-xs tabular-nums text-foreground" aria-label={label}>
                      {value[key]} {unit}
                    </output>
                    <button type="button" aria-label={`More: ${label}`} onClick={() => step(key, 1)} disabled={value[key] >= THRESHOLD_LIMITS[key].max} className="flex size-6 items-center justify-center rounded-md border border-border text-muted-foreground hover:text-foreground disabled:opacity-30">
                      <Plus className="size-3" />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => onChange(null)} className="mt-3 text-[11px] font-medium text-[#c084fc] hover:underline">
              Reset to defaults
            </button>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
