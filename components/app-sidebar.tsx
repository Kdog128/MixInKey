"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MixInKeyLogo } from "@/components/mixinkey-logo";
import { GradientFlowIcon } from "@/components/gradient-flow-icon";
import { NavLink } from "@/components/nav-link";
import { getActiveNavHref, handleNavClick, NAV_GROUPS, type NavGroup } from "@/lib/nav-items";
import { resolveNavPathname } from "@/lib/nav-active";
import { isFullScreenPath } from "@/lib/full-screen-routes";
import { getVisitorClientId } from "@/lib/visitor-id";
import { COHESIVE_PANEL_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** Shared icon bubble — active nav items use the same purple ring + glow as page headers. */
const NAV_ICON_WRAPPER_CLASS =
  "flex size-9 shrink-0 items-center justify-center rounded-xl border transition-all duration-300 ease-in-out";

const NAV_ICON_ACTIVE_CLASS = cn(
  "border-[#a855f7]/60 nav-icon-active-surface",
  COHESIVE_PANEL_CLASS
);

const NAV_ICON_INACTIVE_CLASS =
  "border-transparent bg-transparent group-hover/sidebar:group-hover/nav:border-[#a855f7]/20 group-hover/sidebar:group-hover/nav:bg-[#a855f7]/10";

const labelRevealClass =
  "max-w-0 overflow-hidden whitespace-nowrap opacity-0 transition-[max-width,opacity] duration-300 ease-in-out group-hover/sidebar:max-w-full group-hover/sidebar:opacity-100";

interface AppSidebarProps {
  initialPathname: string;
}

/**
 * The desktop rail: icons only, opening on hover to `w-64` — wide enough for
 * the longest label ("Recommendations") with room to spare. Icons sit at the
 * same x in both states, so nothing jumps as it opens. Every group fits a
 * 1280×720 window; below that the list scrolls without a scrollbar.
 */
export function AppSidebar({ initialPathname }: AppSidebarProps) {
  const clientPathname = usePathname();
  const pathname = resolveNavPathname(clientPathname, initialPathname);
  const activeHref = getActiveNavHref(pathname);

  useEffect(() => {
    getVisitorClientId();
  }, []);

  if (isFullScreenPath(pathname)) return null;

  return (
    <aside
      className={cn(
        "app-sidebar group/sidebar fixed left-0 top-0 z-30 hidden h-screen w-16 flex-col overflow-hidden md:flex",
        "border-r border-transparent bg-transparent",
        "transition-[width,background-color,border-color,box-shadow] duration-300 ease-in-out",
        "hover:w-64 hover:border-sidebar-border hover:bg-sidebar hover:shadow-[4px_0_24px_rgba(0,0,0,0.35)]"
      )}
      aria-label="Main navigation"
    >
      <div
        className="pointer-events-none absolute left-full top-0 z-40 h-full w-10 bg-gradient-to-r from-black/40 to-transparent"
        aria-hidden="true"
      />
      <div className="flex h-full flex-col p-3">
        <Link
          href="/"
          aria-label="MixInKey home"
          className={cn(
            "flex h-11 w-full shrink-0 items-center rounded-xl border border-transparent px-2.5 transition-all duration-300 ease-in-out",
            "group-hover/sidebar:hover:border-[rgba(168,85,247,0.3)] group-hover/sidebar:hover:bg-[rgba(168,85,247,0.1)]",
            "group-hover/sidebar:hover:shadow-[0_0_24px_rgba(168,85,247,0.15)]"
          )}
        >
          <MixInKeyLogo showIcon className="shrink-0" wordmarkClassName={cn("text-[#c084fc]", labelRevealClass)} />
        </Link>

        <nav className="scrollbar-hide mt-1 flex min-h-0 w-full flex-1 flex-col overflow-y-auto overflow-x-hidden">
          {NAV_GROUPS.map((group, i) => (
            <SidebarGroup key={group.id} group={group} first={i === 0} activeHref={activeHref} pathname={pathname} />
          ))}
        </nav>
      </div>
    </aside>
  );
}

/**
 * A group of links under a fixed-height slot, so nothing shifts as the rail
 * opens: a hairline between groups while collapsed, the group's name once
 * open — unless that would repeat its only link (Gigs), where the hairline
 * stays. You sits at the bottom of the rail.
 */
function SidebarGroup({
  group,
  first,
  activeHref,
  pathname,
}: {
  group: NavGroup;
  first: boolean;
  activeHref: string | null;
  pathname: string;
}) {
  const heading = group.items.length > 1 || group.items[0].label !== group.label ? group.label : null;
  return (
    <div role="group" aria-label={group.label} className={cn("flex w-full flex-col gap-0.5", group.id === "you" && "mt-auto")}>
      <div className="relative flex h-6 w-full shrink-0 items-end px-2.5 pb-1" aria-hidden="true">
        {!first && (
          <span
            className={cn(
              "absolute left-1/2 top-1/2 h-px w-6 -translate-x-1/2 bg-border transition-all duration-300 ease-in-out",
              heading ? "group-hover/sidebar:opacity-0" : "group-hover/sidebar:w-full"
            )}
          />
        )}
        {heading && (
          <span className="whitespace-nowrap text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/70 opacity-0 transition-opacity duration-300 group-hover/sidebar:opacity-100">
            {heading}
          </span>
        )}
      </div>
      {group.items.map((item) => {
        const { href, label, icon } = item;
        const active = activeHref === href;

        return (
          <NavLink
            key={href}
            item={item}
            aria-current={active ? "page" : undefined}
            title={label}
            onClick={() => handleNavClick(href, pathname)}
            className={cn(
              "group/nav flex w-full items-center gap-0 rounded-lg border border-transparent bg-transparent px-0.5 py-0.5 transition-colors duration-300 ease-in-out group-hover/sidebar:gap-3",
              !active && "group-hover/sidebar:group-hover/nav:bg-[#a855f7]/10"
            )}
          >
            <span className={cn(NAV_ICON_WRAPPER_CLASS, active ? NAV_ICON_ACTIVE_CLASS : NAV_ICON_INACTIVE_CLASS)}>
              <GradientFlowIcon name={icon} />
            </span>
            <span
              className={cn(
                "min-w-0 text-sm font-medium leading-none",
                labelRevealClass,
                active ? "text-[#c084fc]" : "text-muted-foreground"
              )}
            >
              {label}
            </span>
          </NavLink>
        );
      })}
    </div>
  );
}
