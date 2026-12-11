import type { Metadata } from "next";
import Link from "next/link";
import { GradientFlowIcon } from "@/components/gradient-flow-icon";
import { NAV_GROUPS } from "@/lib/nav-items";
import {
  COHESIVE_INNER_CARD_CLASS,
  EYEBROW_CLASS,
  PAGE_CONTENT_CLASS,
  PAGE_SECTION_CARD_CLASS,
  cohesiveCardStyle,
} from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Page not found" };

/** The app's 404, in the app's dark style (Next's default is black text that vanishes on the dark background). */
export default function NotFound() {
  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "gap-4")}>
        <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-5")} style={cohesiveCardStyle()}>
          <div>
            <p className={EYEBROW_CLASS}>404</p>
            <h1 className="gradient-flow-text mt-1 w-fit text-2xl font-bold tracking-tight">This page doesn&apos;t exist</h1>
            <p className="mt-2 text-sm text-muted-foreground">The link may be old or mistyped. Pick up from here:</p>
          </div>
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="flex flex-col gap-2">
              <h2 className={EYEBROW_CLASS}>{group.label}</h2>
              <ul className="grid gap-2 sm:grid-cols-2">
                {group.items.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className={cn(
                        COHESIVE_INNER_CARD_CLASS,
                        "flex items-center gap-3 px-3 py-2.5 transition-colors hover:border-[#a855f7]/40 hover:bg-[#a855f7]/5",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
                      )}
                    >
                      <GradientFlowIcon name={item.icon} />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-foreground">{item.label}</span>
                        <span className="block truncate text-xs text-muted-foreground">{item.description}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      </div>
    </main>
  );
}
