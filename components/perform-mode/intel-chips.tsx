"use client";

import { Popover } from "@base-ui/react/popover";
import { CalendarClock, Mountain, Sparkles } from "lucide-react";
import { PACING_KINDS, pacingColor, usePacingThresholds } from "@/components/plan/pacing-alerts";
import { PHASE_COLORS, TONE_COLORS } from "@/lib/arc-colors";
import { liveFatigue, setPeak } from "@/lib/perform/intel";
import { formatMinutes, gigMoment, venueClock, type GigClockInput, type GigMoment } from "@/lib/perform/peak";
import type { PerformState } from "@/lib/perform/state";
import { formatClock, type PacingAlert, type PacingKind } from "@/lib/plan/pacing";
import { EYEBROW_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const CHIP = "inline-flex min-h-9 items-center gap-2 rounded-full border bg-black/35 px-3.5 py-1.5 text-sm font-medium text-foreground/90";

/** What breaks each kind of run, for the off-plan search an alert opens. */
export const CONTRAST_LABEL: Partial<Record<PacingKind, string>> = { set: "a breather", bpm: "a tempo change", key: "a key change" };

function momentText(moment: GigMoment): { text: string; color: string } {
  switch (moment.phase) {
    case "before_start":
      return { text: `Doors in ${formatMinutes(moment.minutes)}`, color: PHASE_COLORS.building };
    case "before_peak":
      return { text: `Peak hour in ${formatMinutes(moment.minutes)}`, color: PHASE_COLORS.building };
    case "peak":
      return { text: `Peak hour now · ${formatMinutes(moment.minutes)} left`, color: PHASE_COLORS.peak };
    case "after_peak":
      return { text: moment.minutes != null ? `Peak hour done · ends in ${formatMinutes(moment.minutes)}` : "Peak hour done", color: PHASE_COLORS.comedown };
    case "after_end":
      return { text: `${formatMinutes(moment.minutes)} past the end`, color: TONE_COLORS.hard };
    case "open":
      return { text: moment.minutes != null ? `Ends in ${formatMinutes(moment.minutes)}` : "No end time", color: PHASE_COLORS.building };
  }
}

/**
 * Live set intelligence as quiet, glanceable chips — never pop-ups: the
 * peak-hour countdown on the venue's clock (or the rehearsal clock away from
 * the gig's night), where the set's own peak is against it, and live fatigue
 * alerts on what has actually played (Phase 3's pacing, with the DJ's
 * thresholds from the planner). A fatigue chip opens its detail and can look
 * for a contrasting track off-plan.
 */
export function IntelChips({
  state,
  at,
  gig,
  onFindContrast,
}: {
  state: PerformState;
  at: number;
  gig: GigClockInput | null;
  onFindContrast: (alert: PacingAlert) => void;
}) {
  const [thresholds] = usePacingThresholds();
  const started = state.starts.length > 0;
  const clock = gig ? venueClock(gig, at, state.starts[0] ?? null) : null;
  const moment = gig && clock ? gigMoment(gig, clock.minutes) : null;
  const peak = setPeak(state, at);
  const fatigue = liveFatigue(state, at, thresholds);
  const peakInMin = peak.peakInMs != null ? peak.peakInMs / 60_000 : null;
  // Time awareness: when the set's peak arrives against the planned peak hour.
  const drift = moment?.phase === "before_peak" && peakInMin != null && peak.phase !== "peak" ? peakInMin - moment.minutes : null;
  const late = drift != null && Math.abs(drift) > thresholds.peakToleranceMinutes;

  return (
    <section aria-label="Live set intelligence" className="flex flex-wrap items-center gap-2">
      <span className={cn(EYEBROW_CLASS, "mr-1 text-xs text-foreground/60")}>Live</span>
      {moment && clock && (
        <span className={CHIP} style={{ borderColor: `${momentText(moment).color}80` }} data-chip="peak-hour">
          <CalendarClock className="size-4" style={{ color: momentText(moment).color }} />
          {momentText(moment).text}
          <span className="text-xs font-normal text-foreground/60">
            {clock.live ? "venue clock" : "rehearsal clock"} {formatClock(clock.minutes)}
          </span>
        </span>
      )}
      {peakInMin != null && (
        <span className={CHIP} style={{ borderColor: `${late ? TONE_COLORS.caution : PHASE_COLORS.peak}80` }} data-chip="set-peak">
          <Mountain className="size-4" style={{ color: late ? TONE_COLORS.caution : PHASE_COLORS.peak }} />
          {peak.phase === "peak" ? "At your peak" : peakInMin < 1 ? "Your peak is up next" : `Your peak in ${formatMinutes(peakInMin)}`}
          {late && drift != null && (
            <span className="text-xs font-semibold" style={{ color: TONE_COLORS.caution }}>
              {formatMinutes(Math.abs(drift))} {drift < 0 ? "early" : "late"} for peak hour
            </span>
          )}
        </span>
      )}
      {started && fatigue.length === 0 && (
        <span className={CHIP} style={{ borderColor: `${TONE_COLORS.good}66` }} data-chip="no-fatigue">
          <span aria-hidden="true" className="size-2 rounded-full" style={{ backgroundColor: TONE_COLORS.good }} />
          No fatigue
        </span>
      )}
      {fatigue.map((alert) => (
        <FatigueChip key={alert.id} alert={alert} onFindContrast={onFindContrast} />
      ))}
    </section>
  );
}

function FatigueChip({ alert, onFindContrast }: { alert: PacingAlert; onFindContrast: (alert: PacingAlert) => void }) {
  const kind = PACING_KINDS[alert.kind];
  const color = pacingColor(alert);
  const Icon = kind.icon;
  const contrast = CONTRAST_LABEL[alert.kind];
  return (
    <Popover.Root>
      <Popover.Trigger
        className={cn(CHIP, "transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50")}
        style={{ borderColor: `${color}99` }}
        data-chip={`fatigue-${alert.kind}`}
      >
        <Icon className="size-4" style={{ color }} />
        {kind.label}: {alert.title}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={8} collisionPadding={12} className="z-[250]">
          <Popover.Popup className="w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-2xl outline-none">
            <Popover.Title className="text-sm font-semibold" style={{ color }}>
              {kind.label}
            </Popover.Title>
            <Popover.Description className="mt-1 text-sm leading-relaxed text-foreground/85">{alert.detail}</Popover.Description>
            {contrast && alert.contrast && (
              <Popover.Close
                onClick={() => onFindContrast(alert)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-semibold transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
                style={{ borderColor: `${color}77`, color }}
              >
                <Sparkles className="size-4" />
                Find {contrast} off-plan
              </Popover.Close>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
