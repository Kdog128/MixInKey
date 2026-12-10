"use client";

/**
 * Desktop navigation: a 64 px icon rail on the left edge that widens to show
 * labels while hovered or holding keyboard focus (the `sidebar-open:` variant
 * in app/globals.css). Icons stay put as it widens.
 *
 * Two groups from `lib/nav-items.ts`: the cycle stages, then the tools. Tools
 * collapses (open by default, remembered per browser); a collapsed group still
 * shows the current page. Both groups fit a laptop screen without scrolling —
 * short viewports (`short:`) get smaller items — and anything that still
 * doesn't fit scrolls with the scrollbar hidden.
 *
 * Phones get `components/app-mobile-nav.tsx` instead.
 */
import { useEffect, useId } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, Ellipsis } from "lucide-react";
import { MixInKeyLogo } from "@/components/mixinkey-logo";
import { GradientFlowIcon } from "@/components/gradient-flow-icon";
import {
  CYCLE_NAV_ITEMS,
  getActiveNavHref,
  handleNavClick,
  TOOL_NAV_ITEMS,
  type NavItem,
} from "@/lib/nav-items";
import { resolveNavPathname } from "@/lib/nav-active";
import { useStoredChoice } from "@/lib/stored-choice";
import { getVisitorClientId } from "@/lib/visitor-id";
import { COHESIVE_PANEL_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const TOOLS_KEY = "mixinkey:sidebar-tools";
const TOOLS_STATES = ["open", "closed"] as const;

/** Active nav items use the same purple ring + glow as page headers. */
const NAV_ICON_WRAPPER_CLASS =
  "flex size-9 shrink-0 items-center justify-center rounded-xl border transition-colors duration-300 ease-in-out short:size-8";

const NAV_ICON_ACTIVE_CLASS = cn("border-[#a855f7]/60 nav-icon-active-surface", COHESIVE_PANEL_CLASS);

const NAV_ICON_INACTIVE_CLASS =
  "border-transparent text-muted-foreground group-hover/nav:text-foreground sidebar-open:group-hover/nav:border-[#a855f7]/20 sidebar-open:group-hover/nav:bg-[#a855f7]/10";

/** Horizontal inset that centres a bubble (or the logo icon) in the 64 px rail, so nothing moves as it widens. */
const RAIL_INSET_CLASS = "px-1.5 short:px-2";

const revealClass =
  "max-w-0 overflow-hidden whitespace-nowrap opacity-0 transition-[max-width,opacity] duration-300 ease-in-out sidebar-open:opacity-100";

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50";

interface AppSidebarProps {
  initialPathname: string;
}

export function AppSidebar({ initialPathname }: AppSidebarProps) {
  const clientPathname = usePathname();
  const pathname = resolveNavPathname(clientPathname, initialPathname);
  const activeHref = getActiveNavHref(pathname);
  const [tools, setTools] = useStoredChoice(TOOLS_KEY, TOOLS_STATES, "open");

  useEffect(() => {
    getVisitorClientId();
  }, []);

  return (
    <aside
      className={cn(
        "app-sidebar fixed left-0 top-0 z-30 hidden h-dvh w-16 flex-col overflow-hidden md:flex",
        "border-r border-transparent bg-transparent",
        "transition-[width,background-color,border-color,box-shadow] duration-300 ease-in-out",
        "sidebar-open:w-60 sidebar-open:border-sidebar-border sidebar-open:bg-sidebar sidebar-open:shadow-[4px_0_24px_rgba(0,0,0,0.35)]"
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

        <nav className="scrollbar-hide mt-2 flex w-full flex-1 flex-col gap-2 overflow-y-auto overflow-x-clip overscroll-contain">
          <NavGroup label="Cycle" items={CYCLE_NAV_ITEMS} activeHref={activeHref} pathname={pathname} />
          <NavGroup
            label="Tools"
            items={TOOL_NAV_ITEMS}
            activeHref={activeHref}
            pathname={pathname}
            open={tools === "open"}
            onToggle={() => setTools(tools === "open" ? "closed" : "open")}
          />
        </nav>
      </div>
    </aside>
  );
}

/**
 * A labelled group. The label row keeps its height in the rail, so nothing
 * shifts as the sidebar widens. With `onToggle` the label is a disclosure
 * button: the rail shows a divider while the group is open (an ellipsis while
 * it's closed), and a closed group still lists the current page.
 */
function NavGroup({
  label,
  items,
  activeHref,
  pathname,
  open = true,
  onToggle,
}: {
  label: string;
  items: readonly NavItem[];
  activeHref: string | null;
  pathname: string;
  open?: boolean;
  onToggle?: () => void;
}) {
  const labelId = useId();
  const listId = useId();
  const shown = open ? items : items.filter((item) => item.href === activeHref);
  const labelClass =
    "whitespace-nowrap text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/70 opacity-0 transition-opacity duration-300 sidebar-open:opacity-100";

  return (
    <div role="group" aria-labelledby={labelId} className="flex w-full flex-col gap-0.5">
      <div className="relative flex h-6 w-full shrink-0 items-center short:h-5">
        {onToggle && (
          <span
            className="pointer-events-none absolute inset-x-0 top-1/2 flex -translate-y-1/2 justify-center text-muted-foreground transition-opacity duration-300 sidebar-open:opacity-0"
            aria-hidden="true"
          >
            {open ? <span className="h-px w-6 bg-border" /> : <Ellipsis className="size-4" />}
          </span>
        )}
        {onToggle ? (
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-controls={listId}
            className={cn(
              "group/toggle flex h-full w-full items-center justify-between rounded-md",
              RAIL_INSET_CLASS,
              FOCUS_RING
            )}
          >
            <span id={labelId} className={cn(labelClass, "group-hover/toggle:text-foreground")}>
              {label}
            </span>
            <ChevronDown
              aria-hidden="true"
              className={cn(
                "size-3.5 text-muted-foreground opacity-0 transition-[transform,opacity,color] duration-200 group-hover/toggle:text-foreground sidebar-open:opacity-100",
                !open && "-rotate-90"
              )}
            />
          </button>
        ) : (
          <span id={labelId} className={cn(labelClass, RAIL_INSET_CLASS)}>
            {label}
          </span>
        )}
      </div>
      <div id={listId} className="flex w-full flex-col gap-0.5">
        {shown.map(({ href, label: itemLabel, icon }) => {
          const active = activeHref === href;

          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              title={itemLabel}
              onClick={() => handleNavClick(href, pathname)}
              className={cn(
                "group/nav flex w-full shrink-0 items-center gap-0 rounded-lg py-1 transition-[gap,background-color] duration-300 ease-in-out sidebar-open:gap-3 short:py-0.5",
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
                {itemLabel}
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
