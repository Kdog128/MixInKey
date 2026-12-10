"use client";

import { Check, Wand2, X } from "lucide-react";
import type { StudioTask, TaskTrack } from "@/lib/rmx/moments";
import type { StudioTrack } from "@/lib/studio/use-studio-track";
import { cn } from "@/lib/utils";

export interface TaskAction {
  label: string;
  /** Why it can't run yet, or null when it can. */
  blocked: string | null;
  applied: boolean;
  onApply: () => void;
}

/** "Same track?" check: BPM within 2% and the same key, when both are known. */
function mismatch(expected: TaskTrack, loaded: StudioTrack | null): string | null {
  if (!loaded || loaded.analysis !== "done") return null;
  const notes: string[] = [];
  if (expected.key && loaded.camelot && expected.key !== loaded.camelot.label) {
    notes.push(`reads ${loaded.camelot.label}, the set has ${expected.key}`);
  }
  if (expected.bpm && loaded.bpm && Math.abs(expected.bpm - loaded.bpm) / expected.bpm > 0.02) {
    notes.push(`reads ${loaded.bpm} BPM, the set has ${expected.bpm}`);
  }
  return notes.length ? `${notes.join("; ")}. Check it's the right file, or correct the BPM and key.` : null;
}

/**
 * The RMX task the Set Planner sent: which of your files goes on which deck,
 * and the preset to apply once it's loaded. Nothing applies on its own.
 */
export function RmxTaskBanner({
  task,
  a,
  b,
  action,
  onDismiss,
}: {
  task: StudioTask;
  a: StudioTrack | null;
  b: StudioTrack | null;
  action: TaskAction | null;
  onDismiss: () => void;
}) {
  const decks = [
    { label: "Track A", role: task.mode === "mashup" ? "the vocal" : "the track", expected: task.a, loaded: a },
    ...(task.b ? [{ label: "Track B", role: "the instrumental", expected: task.b, loaded: b }] : []),
  ];

  const title = task.source === "mashups" ? "Mashup idea" : "RMX task from your set";

  return (
    <section
      aria-label={title}
      className="flex flex-col gap-3 rounded-xl border border-[#a855f7]/40 bg-[#a855f7]/[0.07] p-4 shadow-[0_0_24px_rgba(168,85,247,0.15)]"
    >
      <div className="flex items-start gap-2.5">
        <Wand2 className="mt-0.5 size-5 flex-shrink-0 text-[#c084fc]" />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{task.note}</p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={task.source === "mashups" ? "Close the mashup idea" : "Close the RMX task"}
          className="rounded-md p-1 text-muted-foreground hover:bg-white/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
        >
          <X className="size-4" />
        </button>
      </div>

      <ul className="flex flex-col gap-1.5 text-xs">
        {decks.map(({ label, role, expected, loaded }) => {
          const warn = mismatch(expected, loaded);
          return (
            <li key={label} className="flex flex-col gap-0.5">
              <span>
                <span className="font-semibold text-foreground">{label}</span>
                <span className="text-muted-foreground"> ({role}): </span>
                <span className="text-foreground">
                  {expected.artist ? `${expected.artist} – ` : ""}
                  {expected.title}
                </span>
                <span className="font-mono text-muted-foreground">
                  {" "}
                  · {expected.bpm ?? "—"} BPM · {expected.key ?? "—"}
                </span>
                {loaded && !warn && <Check className="ml-1 inline size-3.5 text-emerald-400" aria-label="loaded" />}
              </span>
              {warn && <span className="text-[11px] text-amber-300">{label} {warn}</span>}
            </li>
          );
        })}
      </ul>
      <p className="text-[11px] text-muted-foreground">
        Drop your own files of these tracks into the decks below. They stay in this browser.
      </p>

      {action && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={action.onApply}
            disabled={action.blocked != null || action.applied}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
              action.applied
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-[#a855f7]/40 bg-[#a855f7]/15 text-[#c084fc] hover:bg-[#a855f7]/25 disabled:opacity-50"
            )}
          >
            {action.applied && <Check className="size-3.5" />}
            {action.applied ? "Applied, see Re-edit below" : action.label}
          </button>
          {action.blocked && !action.applied && <span className="text-[11px] text-muted-foreground">{action.blocked}</span>}
        </div>
      )}
    </section>
  );
}
