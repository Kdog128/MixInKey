"use client";

/**
 * Desktop navigation: a 64 px icon rail on the left edge that widens to show
 * labels while hovered or holding keyboard focus (the `sidebar-open:` variant
 * in app/globals.css). Icons stay put as it widens.
 *
 * One block per group in `NAV_GROUPS` (`lib/nav-items.ts`). Each group
 * collapses from its label (open by default, remembered per browser in the
 * `CLOSED_NAV_GROUPS_COOKIE` cookie, which `app/layout.tsx` reads so the
 * server renders it collapsed); a collapsed group still shows the current page. Every group fits a laptop
 * screen without scrolling — short viewports (`short:`) get smaller items —
 * and anything that still doesn't fit scrolls with the scrollbar hidden.
 *
 * Phones get `components/app-mobile-nav.tsx` instead.
 */
import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, Ellipsis } from "lucide-react";
import { MixInKeyLogo } from "@/components/mixinkey-logo";
import { GradientFlowIcon } from "@/components/gradient-flow-icon";
import {
  CLOSED_NAV_GROUPS_COOKIE,
  getActiveNavHref,
  handleNavClick,
  NAV_GROUPS,
  type NavGroup as NavGroupDef,
} from "@/lib/nav-items";
import { resolveNavPathname } from "@/lib/nav-active";
import { isFullScreenPath } from "@/lib/full-screen-routes";
import { getVisitorClientId } from "@/lib/visitor-id";
import { COHESIVE_PANEL_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** Active nav items use the same purple ring + glow as page headers. */
const NAV_ICON_WRAPPER_CLASS =
  "flex size-8 shrink-0 items-center justify-center rounded-xl border transition-colors duration-300 ease-in-out short:size-7";

const NAV_ICON_ACTIVE_CLASS = cn("border-[#a855f7]/60 nav-icon-active-surface", COHESIVE_PANEL_CLASS);

const NAV_ICON_INACTIVE_CLASS =
  "border-transparent text-muted-foreground group-hover/nav:text-foreground sidebar-open:group-hover/nav:border-[#a855f7]/20 sidebar-open:group-hover/nav:bg-[#a855f7]/10";

/** Horizontal inset that centres a bubble in the 64 px rail, so nothing moves as it widens. */
const RAIL_INSET_CLASS = "px-2 short:px-2.5";

const revealClass =
  "max-w-0 overflow-hidden whitespace-nowrap opacity-0 transition-[max-width,opacity] duration-300 ease-in-out sidebar-open:opacity-100";

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50";

type GroupId = NavGroupDef["id"];

/** Remembers the collapsed groups for a year, where the server can read them. */
function saveClosedGroups(ids: ReadonlySet<GroupId>) {
  document.cookie = `${CLOSED_NAV_GROUPS_COOKIE}=${[...ids].join(",")}; path=/; max-age=31536000; samesite=lax`;
}

interface AppSidebarProps {
  initialPathname: string;
  /** Groups the visitor collapsed, from the cookie (read on the server). */
  closedGroups: readonly GroupId[];
}

export function AppSidebar({ initialPathname, closedGroups }: AppSidebarProps) {
  const clientPathname = usePathname();
  const pathname = resolveNavPathname(clientPathname, initialPathname);
  const activeHref = getActiveNavHref(pathname);
  const [closed, setClosed] = useState<ReadonlySet<GroupId>>(() => new Set(closedGroups));

  function toggle(id: GroupId) {
    const next = new Set(closed);
    if (!next.delete(id)) next.add(id);
    setClosed(next);
    saveClosedGroups(next);
  }

  useEffect(() => {
    getVisitorClientId();
  }, []);

  if (isFullScreenPath(pathname)) return null;

  return (
    <aside
      className={cn(
        "app-sidebar fixed left-0 top-0 z-30 hidden h-dvh w-16 flex-col overflow-hidden md:flex",
        "border-r border-transparent bg-transparent",
        "transition-[width,background-color,border-color,box-shadow] duration-300 ease-in-out",
        "sidebar-open:w-64 sidebar-open:border-sidebar-border sidebar-open:bg-sidebar sidebar-open:shadow-[4px_0_24px_rgba(0,0,0,0.35)]"
      )}
      aria-label="Main navigation"
    >
      <div
        className="pointer-events-none absolute left-full top-0 z-40 h-full w-10 bg-gradient-to-r from-black/40 to-transparent"
        aria-hidden="true"
      />
      <div className="flex h-full flex-col px-2 py-3 short:py-2">
        <Link
          href="/"
          aria-label="MixInKey home"
          className={cn(
            "flex h-11 w-full shrink-0 items-center rounded-xl px-3.5 transition-colors duration-300 ease-in-out short:h-10",
            "sidebar-open:hover:bg-[#a855f7]/10",
            FOCUS_RING
          )}
        >
          <MixInKeyLogo
            showIcon
            className="shrink-0 gap-0 transition-[gap] duration-300 sidebar-open:gap-2"
            wordmarkClassName={cn("text-[#c084fc]", revealClass, "sidebar-open:max-w-[5.75rem]")}
          />
        </Link>

        <nav className="scrollbar-hide mt-2 flex w-full flex-1 flex-col gap-1.5 overflow-y-auto overflow-x-clip overscroll-contain short:gap-1">
          {NAV_GROUPS.map((group, index) => (
            <NavGroup
              key={group.id}
              group={group}
              open={!closed.has(group.id)}
              onToggle={() => toggle(group.id)}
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

/**
 * A labelled group whose label is a disclosure button. The label row keeps
 * its height in the rail, so nothing shifts as the sidebar widens: there it
 * shows a divider (except above the first group) while open and an ellipsis
 * while closed. A closed group still lists the current page.
 */
function NavGroup({
  group,
  open,
  onToggle,
  activeHref,
  pathname,
  divider,
}: {
  group: NavGroupDef;
  open: boolean;
  onToggle: () => void;
  activeHref: string | null;
  pathname: string;
  divider: boolean;
}) {
  const labelId = useId();
  const listId = useId();
  const shown = open ? group.items : group.items.filter((item) => item.href === activeHref);

  return (
    <div role="group" aria-labelledby={labelId} className="flex w-full flex-col gap-0.5">
      <div className="relative flex h-6 w-full shrink-0 items-center short:h-5">
        <span
          className="pointer-events-none absolute inset-x-0 top-1/2 flex -translate-y-1/2 justify-center text-muted-foreground transition-opacity duration-300 sidebar-open:opacity-0"
          aria-hidden="true"
        >
          {!open ? <Ellipsis className="size-4" /> : divider && <span className="h-px w-6 bg-border" />}
        </span>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={listId}
          className={cn("group/toggle flex h-full w-full items-center justify-between rounded-md", RAIL_INSET_CLASS, FOCUS_RING)}
        >
          <span
            id={labelId}
            className="whitespace-nowrap text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/70 opacity-0 transition-opacity duration-300 group-hover/toggle:text-foreground sidebar-open:opacity-100"
          >
            {group.label}
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-3.5 text-muted-foreground opacity-0 transition-[transform,opacity,color] duration-200 group-hover/toggle:text-foreground sidebar-open:opacity-100",
              !open && "-rotate-90"
            )}
          />
        </button>
      </div>
      <div id={listId} className="flex w-full flex-col gap-0.5">
        {shown.map(({ href, label, icon }) => {
          const active = activeHref === href;

          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              title={label}
              onClick={() => handleNavClick(href, pathname)}
              className={cn(
                "group/nav flex w-full shrink-0 items-center gap-0 rounded-lg py-1.5 transition-[gap,background-color] duration-300 ease-in-out sidebar-open:gap-3 short:py-1",
                RAIL_INSET_CLASS,
                FOCUS_RING,
                !active && "sidebar-open:hover:bg-[#a855f7]/10"
              )}
            >
              <span className={cn(NAV_ICON_WRAPPER_CLASS, active ? NAV_ICON_ACTIVE_CLASS : NAV_ICON_INACTIVE_CLASS)}>
                <GradientFlowIcon name={icon} muted={!active} className="short:size-4" />
              </span>
              <span
                className={cn(
                  "min-w-0 text-sm font-medium leading-none sidebar-open:max-w-full sidebar-open:flex-1",
                  revealClass,
                  active ? "text-[#c084fc]" : "text-muted-foreground group-hover/nav:text-foreground"
                )}
              >
                {label}
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
