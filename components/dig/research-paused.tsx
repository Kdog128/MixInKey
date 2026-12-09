import { PauseCircle } from "lucide-react";
import type { DigStatus } from "@/lib/dig/client";
import { cn } from "@/lib/utils";

const TITLE: Record<NonNullable<DigStatus["code"]>, string> = {
  no_key: "Research is paused",
  cap_visitor: "Research is paused for today",
  cap_global: "Research is paused for today",
  needs_migration: "Dig needs a database update",
};

/**
 * "Research is paused" (no key, a daily cap, or the Dig migration missing),
 * with the server's reason. Saved pools, reactions and brief-cache hits still
 * work, so this informs rather than blocks.
 */
export function ResearchPaused({ status, className }: { status: DigStatus; className?: string }) {
  if (!status.paused || !status.code) return null;
  return (
    <div role="status" className={cn("flex items-start gap-2.5 rounded-xl border border-amber-400/30 bg-amber-950/40 px-3.5 py-3", className)}>
      <PauseCircle className="mt-0.5 size-4 flex-shrink-0 text-amber-300" aria-hidden="true" />
      <div className="min-w-0 text-sm">
        <p className="font-semibold text-amber-100">{TITLE[status.code]}</p>
        {status.reason && <p className="mt-0.5 text-amber-100/75">{status.reason}</p>}
      </div>
    </div>
  );
}
