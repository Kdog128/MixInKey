"use client";

import { useEffect, useState, type ReactNode } from "react";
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
import { navToolsCookie } from "@/lib/nav-tools";
import { getVisitorClientId } from "@/lib/visitor-id";
import { COHESIVE_PANEL_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/**
 * Shared icon bubble — active nav items use the same purple ring + glow as page headers.
 * Rows shrink on short windows (`short:`, see globals.css) so the whole nav fits a 720 px laptop screen.
 */
const NAV_ICON_WRAPPER_CLASS =
  "flex size-8 shrink-0 items-center justify-center rounded-xl border transition-all duration-300 ease-in-out short:size-7 short:rounded-lg";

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
  /** Tools group open, from the visitor's cookie (`lib/nav-tools.ts`). */
  initialToolsOpen: boolean;
}

export function AppSidebar({ initialPathname, initialToolsOpen }: AppSidebarProps) {
  const clientPathname = usePathname();
  const pathname = resolveNavPathname(clientPathname, initialPathname);
  const activeHref = getActiveNavHref(pathname);

  useEffect(() => {
    getVisitorClientId();
  }, []);

  return (
    <aside
      className={cn(
        "app-sidebar group/sidebar fixed left-0 top-0 z-30 hidden h-screen w-16 flex-col overflow-hidden md:flex",
        "border-r border-transparent bg-transparent",
        "transition-[width,background-color,border-color,box-shadow] duration-300 ease-in-out",
        "hover:w-60 hover:border-sidebar-border hover:bg-sidebar hover:shadow-[4px_0_24px_rgba(0,0,0,0.35)]"
      )}
      aria-label="Main navigation"
    >
      <div
        className="pointer-events-none absolute left-full top-0 z-40 h-full w-10 bg-gradient-to-r from-black/40 to-transparent"
        aria-hidden="true"
      />
      <div className="flex h-full flex-col items-center gap-1 p-3 short:py-2 group-hover/sidebar:items-stretch group-hover/sidebar:px-4">
        <Link
          href="/"
          aria-label="MixInKey home"
          className={cn(
            "flex w-full items-center justify-center gap-2 rounded-xl border border-transparent p-2.5 short:p-2 transition-all duration-300 ease-in-out",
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

        <nav className="scrollbar-hide mt-2 flex w-full flex-1 flex-col gap-1 overflow-y-auto overflow-x-clip short:mt-1 group-hover/sidebar:overflow-x-visible">
          <NavGroup label="Cycle" items={CYCLE_NAV_ITEMS} activeHref={activeHref} pathname={pathname} />
          <ToolsNavGroup activeHref={activeHref} pathname={pathname} initialOpen={initialToolsOpen} />
        </nav>
      </div>
    </aside>
  );
}

const GROUP_LABEL_CLASS =
  "whitespace-nowrap text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/70 opacity-0 transition-opacity duration-300 group-hover/sidebar:opacity-100";

/**
 * The Tools group, collapsible from its label (open by default, remembered per browser).
 * Collapsed, it keeps the current page's tool so you can still see where you are.
 */
function ToolsNavGroup({
  activeHref,
  pathname,
  initialOpen,
}: {
  activeHref: string | null;
  pathname: string;
  initialOpen: boolean;
}) {
  const [open, setOpen] = useState(initialOpen);
  const toggle = () => {
    setOpen(!open);
    document.cookie = navToolsCookie(!open);
  };
  const items = open ? TOOL_NAV_ITEMS : TOOL_NAV_ITEMS.filter((item) => item.href === activeHref);

  return (
    <NavGroup
      label="Tools"
      items={items}
      activeHref={activeHref}
      pathname={pathname}
      header={(labelId) => (
        <button
          type="button"
          aria-expanded={open}
          aria-controls="nav-group-tools-items"
          title={open ? "Hide tools" : "Show tools"}
          onClick={toggle}
          className={cn(
            "group/toggle relative flex h-full w-full items-end gap-1 rounded-md px-3 pb-1 text-left",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
          )}
        >
          {open ? (
            <span
              className="absolute left-1/2 top-1/2 h-px w-6 -translate-x-1/2 bg-border transition-opacity duration-300 group-hover/sidebar:opacity-0"
              aria-hidden="true"
            />
          ) : (
            <Ellipsis
              className="absolute left-1/2 top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 text-muted-foreground transition-opacity duration-300 group-hover/sidebar:opacity-0"
              aria-hidden="true"
            />
          )}
          <span id={labelId} className={cn(GROUP_LABEL_CLASS, "group-hover/toggle:text-foreground")}>
            Tools
          </span>
          <ChevronDown
            className={cn(
              "mb-px size-3 text-muted-foreground/70 opacity-0 transition-[opacity,transform] duration-300 group-hover/sidebar:opacity-100",
              !open && "-rotate-90"
            )}
            aria-hidden="true"
          />
        </button>
      )}
    />
  );
}

/** A labelled group. The label slot keeps its height when collapsed (a short divider shows instead), so nothing shifts on hover. */
function NavGroup({
  label,
  items,
  activeHref,
  pathname,
  header,
}: {
  label: string;
  items: readonly NavItem[];
  activeHref: string | null;
  pathname: string;
  /** Replaces the plain label, e.g. with a toggle; must render an element with `id={labelId}`. */
  header?: (labelId: string) => ReactNode;
}) {
  const labelId = `nav-group-${label.toLowerCase()}`;
  return (
    <div role="group" aria-labelledby={labelId} id={`${labelId}-items`} className="flex w-full flex-col gap-0.5">
      <div className="relative flex h-6 w-full items-end short:h-5">
        {header ? (
          header(labelId)
        ) : (
          <span id={labelId} className={cn(GROUP_LABEL_CLASS, "px-3 pb-1")}>
            {label}
          </span>
        )}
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
              "group/nav flex w-full items-center rounded-lg border border-transparent bg-transparent px-2.5 py-1 transition-colors duration-300 ease-in-out short:py-0.5",
              "justify-center gap-0 group-hover/sidebar:justify-start group-hover/sidebar:gap-3 group-hover/sidebar:px-3",
              !active && "group-hover/sidebar:group-hover/nav:bg-[#a855f7]/10"
            )}
          >
            <span className={cn(NAV_ICON_WRAPPER_CLASS, active ? NAV_ICON_ACTIVE_CLASS : NAV_ICON_INACTIVE_CLASS)}>
              <GradientFlowIcon name={icon} className="short:size-4" />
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
