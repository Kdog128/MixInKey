"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MixInKeyLogo } from "@/components/mixinkey-logo";
import { GradientFlowIcon } from "@/components/gradient-flow-icon";
import {
  getActiveNavHref,
  handleNavClick,
  NAV_GROUPS,
  type NavItem,
} from "@/lib/nav-items";
import { resolveNavPathname } from "@/lib/nav-active";
import { isFullScreenPath } from "@/lib/full-screen-routes";
import { getVisitorClientId } from "@/lib/visitor-id";
import { COHESIVE_PANEL_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** Shared icon bubble — active nav items use the same purple ring + glow as page headers. */
const NAV_ICON_WRAPPER_CLASS =
  "flex size-8 shrink-0 items-center justify-center rounded-xl border transition-all duration-300 ease-in-out [@media(max-height:760px)]:size-7";

const NAV_ICON_ACTIVE_CLASS = cn(
  "border-[#a855f7]/60 nav-icon-active-surface",
  COHESIVE_PANEL_CLASS
);

const NAV_ICON_INACTIVE_CLASS =
  "border-transparent bg-transparent group-hover/sidebar:group-hover/nav:border-[#a855f7]/20 group-hover/sidebar:group-hover/nav:bg-[#a855f7]/10";

const labelRevealClass =
  "max-w-0 overflow-hidden whitespace-nowrap opacity-0 transition-[max-width,opacity] duration-300 ease-in-out group-hover/sidebar:max-w-full group-hover/sidebar:flex-1 group-hover/sidebar:overflow-visible group-hover/sidebar:opacity-100";

const logoWordmarkRevealClass =
  "max-w-0 overflow-hidden whitespace-nowrap opacity-0 transition-[max-width,opacity] duration-300 ease-in-out group-hover/sidebar:max-w-[5.75rem] group-hover/sidebar:overflow-visible group-hover/sidebar:opacity-100";

interface AppSidebarProps {
  initialPathname: string;
}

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
      <div className="flex h-full flex-col items-center gap-1 p-3 group-hover/sidebar:items-stretch group-hover/sidebar:px-4 [@media(max-height:760px)]:py-2">
        <Link
          href="/"
          aria-label="MixInKey home"
          className={cn(
            "flex w-full items-center justify-center gap-2 rounded-xl border border-transparent p-2.5 transition-all duration-300 ease-in-out",
            "group-hover/sidebar:justify-start group-hover/sidebar:px-3",
            "group-hover/sidebar:hover:border-[rgba(168,85,247,0.3)] group-hover/sidebar:hover:bg-[rgba(168,85,247,0.1)]",
            "group-hover/sidebar:hover:shadow-[0_0_24px_rgba(168,85,247,0.15)]"
          )}
        >
          <MixInKeyLogo
            showIcon
            className="shrink-0"
            wordmarkClassName={cn(
              "text-[#c084fc] group-hover/sidebar:overflow-visible",
              logoWordmarkRevealClass
            )}
          />
        </Link>

        <nav className="scrollbar-hide mt-2 flex w-full flex-1 flex-col gap-0.5 overflow-y-auto overflow-x-clip">
          {NAV_GROUPS.map((group, index) => (
            <NavGroup
              key={group.id}
              label={group.label}
              items={group.items}
              activeHref={activeHref}
              pathname={pathname}
              divider={index > 0}
            />
          ))}
        </nav>
      </div>
    </aside>
  );
}

/** A labelled group. The label slot keeps its height when collapsed (a short divider shows instead), so nothing shifts on hover. */
function NavGroup({
  label,
  items,
  activeHref,
  pathname,
  divider = false,
}: {
  label: string;
  items: readonly NavItem[];
  activeHref: string | null;
  pathname: string;
  divider?: boolean;
}) {
  const labelId = `nav-group-${label.toLowerCase()}`;
  return (
    <div role="group" aria-labelledby={labelId} className="flex w-full flex-col gap-0.5">
      <div className="relative flex h-6 w-full items-end px-3 pb-1 [@media(max-height:760px)]:h-4">
        {divider && (
          <span
            className="absolute left-1/2 top-1/2 h-px w-6 -translate-x-1/2 bg-border transition-opacity duration-300 group-hover/sidebar:opacity-0"
            aria-hidden="true"
          />
        )}
        <span
          id={labelId}
          className="whitespace-nowrap text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/70 opacity-0 transition-opacity duration-300 group-hover/sidebar:opacity-100"
        >
          {label}
        </span>
      </div>
      {items.map(({ href, label: itemLabel, icon }) => {
        const active = activeHref === href;

        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            title={itemLabel}
            onClick={() => handleNavClick(href, pathname)}
            className={cn(
              "group/nav flex w-full items-center rounded-lg border border-transparent bg-transparent px-2.5 py-1.5 transition-colors duration-300 ease-in-out [@media(max-height:760px)]:py-1",
              "justify-center gap-0 group-hover/sidebar:justify-start group-hover/sidebar:gap-3 group-hover/sidebar:px-3",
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
              {itemLabel}
            </span>
          </Link>
        );
      })}
    </div>
  );
}
