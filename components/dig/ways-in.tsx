import Link from "next/link";
import { Disc3, PenLine } from "lucide-react";
import { cn } from "@/lib/utils";

const WAYS = [
  { id: "brief", href: "/gigs/new", icon: PenLine, label: "Describe the night", detail: "Write the brief" },
  { id: "track", href: "/gigs/new?from=track", icon: Disc3, label: "Seed one track", detail: "Pick a track, tap the vibe" },
] as const;

export type WayIn = (typeof WAYS)[number]["id"];

/** The two ways into Dig, as a segmented switch of links (the current one, if any, is `aria-current`). */
export function WaysIn({ current, className }: { current?: WayIn; className?: string }) {
  return (
    <nav aria-label="Ways to start a gig" className={cn("grid grid-cols-2 gap-1 rounded-2xl border border-border bg-zinc-950/70 p-1 backdrop-blur-sm", className)}>
      {WAYS.map(({ id, href, icon: Icon, label, detail }) => {
        const active = id === current;
        return (
          <Link
            key={id}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-h-14 items-center gap-2.5 rounded-xl border px-3 py-2 transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
              active ? "border-[#a855f7]/50 bg-[#a855f7]/15" : "border-transparent hover:bg-[#a855f7]/10"
            )}
          >
            <Icon className={cn("size-5 flex-shrink-0", active ? "text-[#c084fc]" : "text-muted-foreground")} aria-hidden="true" />
            <span className="min-w-0">
              <span className={cn("block text-sm leading-tight font-semibold sm:truncate", active ? "text-[#d8b4fe]" : "text-foreground")}>{label}</span>
              <span className="hidden truncate text-xs text-muted-foreground sm:block">{detail}</span>
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
