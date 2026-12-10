"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { APP_ICONS, type AppIconName } from "@/lib/app-icons";
import {
  getActiveNavHref,
  handleNavClick,
  mobileNavLayout,
} from "@/lib/nav-items";
import { resolveNavPathname } from "@/lib/nav-active";
import { isFullScreenPath } from "@/lib/full-screen-routes";
import { getVisitorClientId } from "@/lib/visitor-id";
import { cn } from "@/lib/utils";

const NAV_ICON_WRAPPER_CLASS = "flex h-7 w-12 shrink-0 items-center justify-center rounded-full transition-colors";

const NAV_ICON_ACTIVE_CLASS = "brand-gradient-fill text-white";

const NAV_ICON_INACTIVE_CLASS = "text-muted-foreground";

const SLOT_CLASS = "flex h-full w-full min-w-0 flex-col items-center justify-center gap-0.5 px-1";

const { bar: BAR_ITEMS, sheet: SHEET_ITEMS } = mobileNavLayout();

interface AppMobileNavProps {
  initialPathname: string;
}

export function AppMobileNav({ initialPathname }: AppMobileNavProps) {
  const clientPathname = usePathname();
  const pathname = resolveNavPathname(clientPathname, initialPathname);
  const activeHref = getActiveNavHref(pathname);
  const toolsActive = SHEET_ITEMS.some((item) => item.href === activeHref);
  const [toolsOpen, setToolsOpen] = useState(false);
  const sheetId = useId();
  const toolsButtonRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getVisitorClientId();
  }, []);

  useEffect(() => {
    if (!toolsOpen) return;
    sheetRef.current?.querySelector<HTMLElement>("a")?.focus();

    function close(returnFocus: boolean) {
      setToolsOpen(false);
      if (returnFocus) toolsButtonRef.current?.focus();
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") close(true);
    }
    function onPointerDown(e: PointerEvent) {
      const target = e.target as Node;
      if (!sheetRef.current?.contains(target) && !toolsButtonRef.current?.contains(target)) close(false);
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [toolsOpen]);

  if (isFullScreenPath(pathname)) return null;

  return (
    <nav
      className="app-mobile-nav fixed inset-x-0 bottom-0 z-40 border-t border-sidebar-border bg-sidebar md:hidden"
      aria-label="Main navigation"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      {toolsOpen && (
        <div
          ref={sheetRef}
          id={sheetId}
          role="dialog"
          aria-label="More"
          className="absolute inset-x-3 bottom-[calc(100%+0.5rem)] max-h-[calc(100dvh-5.25rem-env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain rounded-xl border border-border bg-popover p-2 shadow-2xl"
        >
          <p className="px-3 pb-1 pt-2 text-[11px] font-medium text-muted-foreground">
            More
          </p>
          <ul className="flex flex-col">
            {SHEET_ITEMS.map(({ href, label, icon, description }) => {
              const active = activeHref === href;
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    onClick={() => {
                      handleNavClick(href, pathname);
                      setToolsOpen(false);
                    }}
                    className={cn(
                      "flex items-center gap-3 rounded-lg px-3 py-2.5 transition-colors",
                      "hover:bg-white/[0.05] focus-visible:bg-white/[0.05] focus-visible:outline-none",
                      active && "bg-white/[0.05]"
                    )}
                  >
                    <NavIcon icon={icon} active={active} />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-foreground">
                        {label}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">{description}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <ul className="grid h-[4.25rem]" style={{ gridTemplateColumns: `repeat(${BAR_ITEMS.length + 1}, minmax(0, 1fr))` }}>
        {BAR_ITEMS.map(({ href, label, mobileLabel, icon }) => {
          const active = activeHref === href;

          return (
            <li key={href} className="min-w-0">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                aria-label={label}
                title={label}
                onClick={() => handleNavClick(href, pathname)}
                className={SLOT_CLASS}
              >
                <NavIcon icon={icon} active={active} />
                <SlotLabel active={active}>{mobileLabel}</SlotLabel>
              </Link>
            </li>
          );
        })}
        <li className="min-w-0">
          <button
            ref={toolsButtonRef}
            type="button"
            aria-expanded={toolsOpen}
            aria-controls={toolsOpen ? sheetId : undefined}
            aria-haspopup="dialog"
            onClick={() => setToolsOpen((open) => !open)}
            className={SLOT_CLASS}
          >
            <NavIcon icon="layout-grid" active={toolsActive || toolsOpen} />
            <SlotLabel active={toolsActive || toolsOpen}>More</SlotLabel>
          </button>
        </li>
      </ul>
    </nav>
  );
}

function NavIcon({ icon, active }: { icon: AppIconName; active: boolean }) {
  const Icon = APP_ICONS[icon];
  return (
    <span className={cn(NAV_ICON_WRAPPER_CLASS, active ? NAV_ICON_ACTIVE_CLASS : NAV_ICON_INACTIVE_CLASS)}>
      <Icon className="size-[18px]" aria-hidden />
    </span>
  );
}

function SlotLabel({ active, children }: { active: boolean; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "w-full truncate text-center text-[10px] font-medium leading-tight",
        active ? "brand-gradient-text" : "text-muted-foreground"
      )}
    >
      {children}
    </span>
  );
}
