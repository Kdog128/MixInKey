import { Check } from "lucide-react";
import { CYCLE_STAGES, cycleStageFor, cycleStepStates, type CycleStepState, type GigStatus } from "@/lib/cycle";
import { cn } from "@/lib/utils";

const STATE_TEXT: Record<CycleStepState, string> = {
  done: "done",
  current: "current stage",
  upcoming: "upcoming",
};

const NODE_CLASS: Record<CycleStepState, string> = {
  done: "border-[#a855f7]/70 bg-[#a855f7]/25 text-[#d8b4fe]",
  current:
    "border-transparent bg-gradient-to-br from-[#a855f7] to-[#3b82f6] shadow-[0_0_14px_rgba(168,85,247,0.55)]",
  upcoming: "border-border bg-zinc-950/80",
};

/**
 * Where a gig is in Dig → Plan → Prep → Perform → Review. `full` labels every
 * step (gig page); `compact` is a row of dots plus the current stage (lists).
 * Stages that aren't built yet stay visible, dimmed, with a note for screen
 * readers and on hover.
 */
export function CycleIndicator({
  status,
  variant = "full",
  className,
}: {
  status: GigStatus;
  variant?: "full" | "compact";
  className?: string;
}) {
  const states = cycleStepStates(status);
  const current = cycleStageFor(status);
  const label = `Gig stage: ${current.label}, ${CYCLE_STAGES.indexOf(current) + 1} of ${CYCLE_STAGES.length}`;

  if (variant === "compact") {
    return (
      <div className={cn("inline-flex items-center gap-2", className)}>
        <ol aria-label={label} className="flex items-center gap-1">
          {CYCLE_STAGES.map((stage, i) => (
            <li key={stage.id} aria-current={states[i] === "current" ? "step" : undefined} className="flex items-center gap-1">
              {i > 0 && (
                <span
                  aria-hidden="true"
                  className={cn("h-px w-2", states[i] === "upcoming" ? "bg-border" : "bg-[#a855f7]/60")}
                />
              )}
              <span
                title={`${stage.label}: ${STATE_TEXT[states[i]]}`}
                className={cn("block rounded-full border", NODE_CLASS[states[i]], states[i] === "current" ? "size-2.5" : "size-2")}
              />
              <span className="sr-only">
                {stage.label}, {STATE_TEXT[states[i]]}
              </span>
            </li>
          ))}
        </ol>
        <span aria-hidden="true" className="text-xs font-semibold text-[#c084fc]">
          {current.label}
        </span>
      </div>
    );
  }

  return (
    <ol aria-label={label} className={cn("grid grid-cols-5", className)}>
      {CYCLE_STAGES.map((stage, i) => {
        const state = states[i];
        const unbuilt = stage.href == null;
        const note = unbuilt ? "not built yet" : null;
        return (
          <li
            key={stage.id}
            aria-current={state === "current" ? "step" : undefined}
            title={note ? `${stage.label}: ${note}` : stage.summary}
            className="relative flex min-w-0 flex-col items-center gap-1.5 px-1 text-center"
          >
            {i > 0 && (
              <span
                aria-hidden="true"
                className={cn("absolute right-1/2 left-0 top-3 h-px", state === "upcoming" ? "bg-border" : "bg-[#a855f7]/60")}
              />
            )}
            {i < CYCLE_STAGES.length - 1 && (
              <span
                aria-hidden="true"
                className={cn("absolute left-1/2 right-0 top-3 h-px", state === "done" ? "bg-[#a855f7]/60" : "bg-border")}
              />
            )}
            <span
              aria-hidden="true"
              className={cn(
                "relative z-10 flex size-6 items-center justify-center rounded-full border",
                NODE_CLASS[state],
                unbuilt && state === "upcoming" && "border-dashed"
              )}
            >
              {state === "done" && <Check className="size-3.5" strokeWidth={3} />}
              {state === "current" && <span className="size-2 rounded-full bg-white" />}
            </span>
            <span
              className={cn(
                "text-xs font-semibold",
                state === "current" ? "text-[#c084fc]" : state === "done" ? "text-foreground" : "text-muted-foreground",
                unbuilt && state === "upcoming" && "text-muted-foreground/60"
              )}
            >
              {stage.label}
              <span className="sr-only">
                , {STATE_TEXT[state]}
                {note ? `, ${note}` : ""}
              </span>
            </span>
            <span aria-hidden="true" className="hidden text-[11px] leading-snug text-muted-foreground sm:block">
              {stage.summary}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
