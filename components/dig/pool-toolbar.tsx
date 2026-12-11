"use client";

import { Menu } from "@base-ui/react/menu";
import { Switch } from "@base-ui/react/switch";
import { ArrowUpDown, Check, ChevronDown } from "lucide-react";
import { POOL_SORTS, type PoolSort } from "@/lib/dig/sort";
import { EYEBROW_CLASS, SECONDARY_BUTTON_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** "Sort ▾" (the four orders, Krate's "Order the pool") and the Transitions switch. */
export function PoolToolbar({
  sort,
  onSort,
  transitions,
  onTransitions,
  disabled,
}: {
  sort: PoolSort;
  onSort: (sort: PoolSort) => void;
  transitions: boolean;
  onTransitions: (on: boolean) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Menu.Root>
        <Menu.Trigger disabled={disabled} className={cn(SECONDARY_BUTTON_CLASS, "min-h-10 data-[popup-open]:border-[#a855f7]/40 data-[popup-open]:text-[#c084fc]")} style={cohesiveSurfaceStyle()}>
          <ArrowUpDown className="size-4" />
          Sort
          <span className="hidden text-xs text-muted-foreground sm:inline">· {POOL_SORTS.find((s) => s.id === sort)?.label}</span>
          <ChevronDown className="size-3.5 text-muted-foreground" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner sideOffset={6} align="start" className="z-[250]">
            <Menu.Popup className="min-w-64 rounded-xl border border-border bg-popover p-1.5 shadow-2xl outline-none">
              <Menu.Group>
                <Menu.GroupLabel className={cn(EYEBROW_CLASS, "px-2.5 pt-1.5 pb-1")}>Order the pool</Menu.GroupLabel>
                <Menu.RadioGroup value={sort} onValueChange={(value: PoolSort) => onSort(value)}>
                  {POOL_SORTS.map((option) => (
                    <Menu.RadioItem
                      key={option.id}
                      value={option.id}
                      className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg px-2.5 text-sm text-foreground outline-none data-[highlighted]:bg-[#a855f7]/15 data-[highlighted]:text-[#d8b4fe]"
                    >
                      <span className="flex size-4 items-center justify-center">
                        <Menu.RadioItemIndicator>
                          <Check className="size-4 text-muted-foreground" />
                        </Menu.RadioItemIndicator>
                      </span>
                      {option.label}
                    </Menu.RadioItem>
                  ))}
                </Menu.RadioGroup>
              </Menu.Group>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>

      <label className={cn(SECONDARY_BUTTON_CLASS, "min-h-10 cursor-pointer gap-2.5 hover:text-inherit")} style={cohesiveSurfaceStyle()}>
        Transitions
        <Switch.Root
          checked={transitions}
          onCheckedChange={(on) => onTransitions(on)}
          aria-label="Show transition badges"
          className="relative inline-flex h-5 w-9 flex-shrink-0 items-center rounded-full border border-border bg-zinc-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50 data-[checked]:border-[#a855f7]/60 data-[checked]:bg-[#a855f7]/60"
        >
          <Switch.Thumb className="block size-3.5 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[checked]:translate-x-[1.125rem]" />
        </Switch.Root>
      </label>
    </div>
  );
}
