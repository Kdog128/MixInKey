"use client";

import { Menu } from "@base-ui/react/menu";
import { Ban, Check, EllipsisVertical, Infinity as InfinityIcon, Skull, type LucideIcon } from "lucide-react";
import { setMark, useGraveyard, type MarkInput } from "@/lib/graveyard/client";
import { LIST_COPY, type MarkContext, type TrackList } from "@/lib/graveyard/model";
import { EYEBROW_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

type Choice = TrackList | "none";

export const LIST_LOOK: Record<TrackList, { icon: LucideIcon; text: string; chip: string }> = {
  always: { icon: InfinityIcon, text: "text-emerald-300", chip: "border-emerald-300/40 bg-emerald-400/10 text-emerald-200" },
  never: { icon: Ban, text: "text-rose-300", chip: "border-rose-300/40 bg-rose-400/10 text-rose-200" },
};

const CHOICES: { value: Choice; label: string; hint: string; icon: LucideIcon; text: string }[] = [
  { value: "always", label: LIST_COPY.always.label, hint: "Digs and the bench lean toward it", ...LIST_LOOK.always },
  { value: "never", label: LIST_COPY.never.label, hint: "Left out of digs and recommendations", ...LIST_LOOK.never },
  { value: "none", label: "On neither list", hint: "No standing effect", icon: Skull, text: "text-muted-foreground" },
];

const TRIGGER_CLASS =
  "flex size-8 flex-shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50 disabled:opacity-40 data-[popup-open]:bg-white/10 data-[popup-open]:text-foreground";

/**
 * The never-play / always-play control on a track card (Phase 6 graveyard
 * lists): a small button that shows the track's list (∞ always, ⃠ never, ⋮
 * neither) and opens a menu to change it. Every card on the page shares the
 * lists (`useGraveyard`), so marking a track anywhere updates it everywhere.
 * `className` sizes the trigger to its row's other icon buttons.
 */
export function TrackMarkMenu({ track, context, className }: { track: MarkInput; context: MarkContext; className?: string }) {
  const { index, isBusy } = useGraveyard();
  const list = index.listOf(track);
  const Icon = list ? LIST_LOOK[list].icon : EllipsisVertical;
  const label = `Track lists for ${track.title}${list ? `: ${LIST_COPY[list].label.toLowerCase()}` : ""}`;
  return (
    <Menu.Root>
      <Menu.Trigger disabled={isBusy(track)} aria-label={label} data-mark={list ?? "none"} className={cn(TRIGGER_CLASS, list && LIST_LOOK[list].text, className)}>
        <Icon className="size-4" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={6} align="end" collisionPadding={12} className="z-[250]">
          <Menu.Popup className="min-w-64 rounded-xl border border-border bg-popover p-1.5 shadow-2xl outline-none">
            <Menu.Group>
              <Menu.GroupLabel className={cn(EYEBROW_CLASS, "truncate px-2.5 pt-1.5 pb-1")}>{track.title}</Menu.GroupLabel>
              <Menu.RadioGroup value={list ?? "none"} onValueChange={(value: Choice) => void setMark(track, value === "none" ? null : value, context)}>
                {CHOICES.map((choice) => (
                  <Menu.RadioItem
                    key={choice.value}
                    value={choice.value}
                    closeOnClick
                    className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm text-foreground outline-none data-[highlighted]:bg-[#a855f7]/15 data-[highlighted]:text-[#d8b4fe]"
                  >
                    <choice.icon className={cn("size-4 flex-shrink-0", choice.text)} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block">{choice.label}</span>
                      <span className="block text-[11px] text-muted-foreground">{choice.hint}</span>
                    </span>
                    <Menu.RadioItemIndicator className="flex size-4 flex-shrink-0 items-center justify-center">
                      <Check className="size-4 text-[#c084fc]" />
                    </Menu.RadioItemIndicator>
                  </Menu.RadioItem>
                ))}
              </Menu.RadioGroup>
            </Menu.Group>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
