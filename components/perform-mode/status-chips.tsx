"use client";

import type { ControllerSync } from "@/lib/midi/use-controller-sync";
import type { LogStatus } from "@/lib/perform/outbox";
import type { PerformLogState } from "@/lib/perform/use-perform-log";
import type { WakeLockStatus } from "@/lib/perform/use-screen";
import { cn } from "@/lib/utils";

type Tone = "ok" | "warn" | "idle";

const TONE: Record<Tone, { chip: string; dot: string }> = {
  ok: { chip: "border-emerald-500/30 bg-emerald-500/10 text-emerald-200", dot: "bg-emerald-400" },
  warn: { chip: "border-amber-400/35 bg-amber-500/10 text-amber-200", dot: "bg-amber-300" },
  idle: { chip: "border-border bg-black/30 text-foreground/75", dot: "bg-muted-foreground/60" },
};

const CHIP = "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium";

export function Chip({ tone, title, children, onClick }: { tone: Tone; title?: string; children: React.ReactNode; onClick?: () => void }) {
  const body = (
    <>
      <span aria-hidden="true" className={cn("size-1.5 rounded-full", TONE[tone].dot)} />
      {children}
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} title={title} className={cn(CHIP, TONE[tone].chip, "transition-colors hover:brightness-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50")}>
      {body}
    </button>
  ) : (
    <span title={title} className={cn(CHIP, TONE[tone].chip)}>
      {body}
    </span>
  );
}

/** A short label on phones, the full one from `sm`. */
export function Short({ short, long }: { short: string; long: string }) {
  return (
    <>
      <span className="sm:hidden">{short}</span>
      <span className="hidden sm:inline">{long}</span>
    </>
  );
}

export const LOG: Record<LogStatus, { tone: Tone; short: string; label: (pending: number) => string; title: string }> = {
  saved: { tone: "ok", short: "Saved", label: () => "Log saved", title: "Every step of the set is saved with its time." },
  saving: { tone: "idle", short: "Saving", label: () => "Saving log…", title: "Sending the latest steps." },
  offline: { tone: "warn", short: "Offline", label: (n) => `Offline · ${n} waiting`, title: "Can't reach MixInKey. The log is kept in this browser and goes up when the connection is back." },
  local: {
    tone: "warn",
    short: "Log on device",
    label: () => "Log kept in this browser",
    title: "The perform log needs a database update that hasn't been applied to this site yet. Every step is kept in this browser and uploads once it is.",
  },
};

/**
 * Perform mode's status line: whether the screen is kept awake (with the
 * fallback advice when the browser can't), whether the perform log is saved,
 * the controller (opens its panel) and the crowd screen (opens Visuals).
 * `Chip`, `Short` and `LOG` are shared with Chill mode's status line.
 */
export function StatusChips({
  wake,
  log,
  started,
  controller,
  onController,
  crowdScreens,
  onCrowd,
}: {
  wake: WakeLockStatus;
  log: PerformLogState;
  /** The log starts with the set. */
  started: boolean;
  controller: ControllerSync;
  onController: () => void;
  /** Crowd screens connected on this device. */
  crowdScreens: number;
  onCrowd: () => void;
}) {
  const logInfo = started || log.pending > 0 ? LOG[log.status] : { tone: "idle" as const, short: "Log", label: () => "Log starts with the set", title: "Every step is logged with its time from the first track." };
  const connected = controller.status === "ready" && controller.input != null;
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="Status" role="group">
      <Chip
        tone={wake === "on" ? "ok" : "warn"}
        title={
          wake === "on"
            ? "The screen won't dim or lock while Perform mode is open."
            : "This browser didn't keep the screen awake (no Wake Lock support, battery saver, or it was refused). Turn off auto-lock and sleep for the set."
        }
      >
        <span data-testid="wake-lock" data-wake={wake}>
          <Short short={wake === "on" ? "Awake" : "May sleep"} long={wake === "on" ? "Screen stays on" : "Screen may sleep · turn off auto-lock"} />
        </span>
      </Chip>
      <Chip tone={logInfo.tone} title={logInfo.title}>
        <span data-testid="log-status" data-log={log.status}>
          <Short short={logInfo.short} long={logInfo.label(log.pending)} />
        </span>
      </Chip>
      <Chip tone={connected ? "ok" : "idle"} onClick={onController} title="Connect or check the controller">
        {connected ? controller.input!.name : <Short short="No MIDI" long="No controller" />}
      </Chip>
      <Chip tone={crowdScreens > 0 ? "ok" : "idle"} onClick={onCrowd} title="Open or check the crowd screen">
        <span data-testid="crowd-chip" data-screens={crowdScreens}>
          {crowdScreens > 0 ? <Short short="Crowd ✓" long={crowdScreens === 1 ? "Crowd screen connected" : `${crowdScreens} crowd screens`} /> : <Short short="No crowd" long="No crowd screen" />}
        </span>
      </Chip>
    </div>
  );
}
