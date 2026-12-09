import { PauseCircle } from "lucide-react";
import type { DigStatus } from "@/lib/dig/client";
import { cn } from "@/lib/utils";

const TITLE: Record<NonNullable<DigStatus["code"]>, string> = {
  no_key: "Research is paused",
  cap_visitor: "Research is paused for today",
  cap_global: "Research is paused for today",
  needs_migration: "Dig needs a database update",
};

/** The server's reason reads "Research is paused…: why"; bold the lead, or fall back to a title per code. */
function split(status: DigStatus): [string, string | null] {
  const reason = status.reason ?? "";
  const at = reason.indexOf(": ");
  if (at > 0 && at < 60) return [reason.slice(0, at), reason.slice(at + 2)];
  return [TITLE[status.code!], reason || null];
}

/**
 * "Research is paused" (no key, a daily cap, or the Dig migration missing),
 * with the server's reason. Saved pools, reactions and brief-cache hits still
 * work, so this informs rather than blocks.
 */
export function ResearchPaused({ status, className }: { status: DigStatus; className?: string }) {
  if (!status.paused || !status.code) return null;
  const [title, body] = split(status);
  return (
    <div role="status" className={cn("flex items-start gap-2.5 rounded-xl border border-amber-400/30 bg-amber-950/40 px-3.5 py-3", className)}>
      <PauseCircle className="mt-0.5 size-4 flex-shrink-0 text-amber-300" aria-hidden="true" />
      <p className="min-w-0 text-sm text-amber-100/75">
        <span className="font-semibold text-amber-100">{title}</span>
        {body && <span className="block">{body.charAt(0).toUpperCase() + body.slice(1)}</span>}
      </p>
    </div>
  );
}
