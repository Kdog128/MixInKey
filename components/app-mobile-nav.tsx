"use client";

import { useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { GradientFlowIcon } from "@/components/gradient-flow-icon";
import { NavLink } from "@/components/nav-link";
import type { GradientFlowIconName } from "@/lib/gradient-flow-masks";
import {
  getActiveNavHref,
  handleNavClick,
  mobileNavLayout,
} from "@/lib/nav-items";
import { resolveNavPathname } from "@/lib/nav-active";
import { isFullScreenPath } from "@/lib/full-screen-routes";
import { getVisitorClientId } from "@/lib/visitor-id";
import { COHESIVE_PANEL_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const NAV_ICON_WRAPPER_CLASS =
  "flex size-8 shrink-0 items-center justify-center rounded-xl border transition-all duration-300 ease-in-out";

const NAV_ICON_ACTIVE_CLASS = cn(
  "border-[#a855f7]/60 nav-icon-active-surface",
  COHESIVE_PANEL_CLASS
);

const NAV_ICON_INACTIVE_CLASS = "border-transparent bg-transparent";

const SLOT_CLASS = "flex h-full w-full min-w-0 flex-col items-center justify-center gap-0.5 px-1";

const { bar: BAR_ITEMS, sheet: SHEET_GROUPS } = mobileNavLayout();

interface AppMobileNavProps {
  initialPathname: string;
}

export function AppMobileNav({ initialPathname }: AppMobileNavProps) {
  const clientPathname = usePathname();
  const pathname = resolveNavPathname(clientPathname, initialPathname);
  const activeHref = getActiveNavHref(pathname);
  const moreActive = SHEET_GROUPS.some((group) => group.items.some((item) => item.href === activeHref));
  const [moreOpen, setMoreOpen] = useState(false);
  const sheetId = useId();
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getVisitorClientId();
  }, []);

  useEffect(() => {
    if (!moreOpen) return;
    sheetRef.current?.querySelector<HTMLElement>("a")?.focus();

    function close(returnFocus: boolean) {
      setMoreOpen(false);
      if (returnFocus) moreButtonRef.current?.focus();
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") close(true);
    }
    function onPointerDown(e: PointerEvent) {
      const target = e.target as Node;
      if (!sheetRef.current?.contains(target) && !moreButtonRef.current?.contains(target)) close(false);
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [moreOpen]);

  if (isFullScreenPath(pathname)) return null;

  return (
    <nav
      className="app-mobile-nav fixed inset-x-0 bottom-0 z-40 border-t border-sidebar-border bg-sidebar/95 backdrop-blur-md md:hidden"
      aria-label="Main navigation"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      {moreOpen && (
        <div
          ref={sheetRef}
          id={sheetId}
          role="dialog"
          aria-label="More"
          className="absolute inset-x-3 bottom-[calc(100%+0.5rem)] max-h-[calc(100dvh-100%-1rem)] overflow-y-auto rounded-2xl border border-border bg-popover p-2 shadow-2xl"
        >
          {SHEET_GROUPS.map((group) => (
            <div key={group.id} role="group" aria-labelledby={`${sheetId}-${group.id}`}>
              <p id={`${sheetId}-${group.id}`} className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                {group.label}
              </p>
              <ul className="flex flex-col">
                {group.items.map((item) => {
                  const { href, label, icon, description } = item;
                  const active = activeHref === href;
                  return (
                    <li key={href}>
                      <NavLink
                        item={item}
                        aria-current={active ? "page" : undefined}
                        onClick={() => {
                          handleNavClick(href, pathname);
                          setMoreOpen(false);
                        }}
                        className={cn(
                          "flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors",
                          "hover:bg-[#a855f7]/10 focus-visible:bg-[#a855f7]/10 focus-visible:outline-none",
                          active && "bg-[#a855f7]/10"
                        )}
                      >
                        <NavIcon icon={icon} active={active} />
                        <span className="min-w-0">
                          <span className={cn("block text-sm font-medium", active ? "text-[#c084fc]" : "text-foreground")}>
                            {label}
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">{description}</span>
                        </span>
                      </NavLink>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}

      <ul className="grid h-[4.25rem]" style={{ gridTemplateColumns: `repeat(${BAR_ITEMS.length + 1}, minmax(0, 1fr))` }}>
        {BAR_ITEMS.map((item) => {
          const { href, label, mobileLabel, icon } = item;
          const active = activeHref === href;

          return (
            <li key={href} className="min-w-0">
              <NavLink
                item={item}
                aria-current={active ? "page" : undefined}
                aria-label={label}
                title={label}
                onClick={() => handleNavClick(href, pathname)}
                className={SLOT_CLASS}
              >
                <NavIcon icon={icon} active={active} />
                <SlotLabel active={active}>{mobileLabel}</SlotLabel>
              </NavLink>
            </li>
          );
        })}
        <li className="min-w-0">
          <button
            ref={moreButtonRef}
            type="button"
            aria-expanded={moreOpen}
            aria-controls={moreOpen ? sheetId : undefined}
            aria-haspopup="dialog"
            onClick={() => setMoreOpen((open) => !open)}
            className={SLOT_CLASS}
          >
            <NavIcon icon="layout-grid" active={moreActive || moreOpen} />
            <SlotLabel active={moreActive || moreOpen}>More</SlotLabel>
          </button>
        </li>
      </ul>
    </nav>
  );
}

function NavIcon({ icon, active }: { icon: GradientFlowIconName; active: boolean }) {
  return (
    <span className={cn(NAV_ICON_WRAPPER_CLASS, active ? NAV_ICON_ACTIVE_CLASS : NAV_ICON_INACTIVE_CLASS)}>
      <GradientFlowIcon name={icon} className="size-4" />
    </span>
  );
}

function SlotLabel({ active, children }: { active: boolean; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "w-full truncate text-center text-[10px] font-medium leading-tight",
        active ? "text-[#c084fc]" : "text-muted-foreground"
      )}
    >
      {children}
    </span>
  );
}
