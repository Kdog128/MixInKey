"use client";

import { CalendarDays, Disc3, ListMusic } from "lucide-react";
import { formatGigDate, type Gig } from "@/lib/gigs/model";
import { performPickKey, type PerformPick } from "@/lib/perform-pick";
import { EYEBROW_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

export interface SavedSetOption {
  id: string;
  name: string;
  created_at: string;
  track_count: number;
}

const trackCount = (n: number) => `${n} ${n === 1 ? "track" : "tracks"}`;

/**
 * The launcher's choice of what to play: the Set Planner's working set, a gig
 * (its linked set) or a saved set. A native radio group, so arrow keys move
 * between options. Each option's input covers its card, so the whole card
 * is the click target.
 */
export function SetPicker({
  workingSet,
  gigs,
  savedSets,
  selected,
  onSelect,
}: {
  workingSet: { name: string | null; trackCount: number };
  gigs: Gig[];
  savedSets: SavedSetOption[];
  selected: string | null;
  onSelect: (pick: PerformPick) => void;
}) {
  const option = (pick: PerformPick, props: Omit<OptionProps, "checked" | "onChange" | "value">) => {
    const key = performPickKey(pick);
    return <Option key={key} value={key} checked={selected === key} onChange={() => onSelect(pick)} {...props} />;
  };

  return (
    <div role="radiogroup" aria-label="Set to perform" className="flex flex-col gap-4">
      <Group title="From the Set Planner">
        {option({ kind: "local" }, {
          icon: Disc3,
          title: workingSet.name ?? "Working set",
          detail: workingSet.trackCount > 0 ? `${trackCount(workingSet.trackCount)} · what's in the Set Planner now` : "Empty. Add tracks in the Set Planner",
          disabled: workingSet.trackCount === 0,
        })}
      </Group>

      {gigs.length > 0 && (
        <Group title="Gigs">
          {gigs.map((gig) => {
            const set = gig.sets[0];
            const date = formatGigDate(gig.gig_date);
            return option({ kind: "gig", id: gig.id }, {
              icon: CalendarDays,
              title: gig.name,
              detail: [date, set ? `${set.name} · ${trackCount(set.track_count)}` : "No set linked yet"].filter(Boolean).join(" · "),
              disabled: !set,
            });
          })}
        </Group>
      )}

      {savedSets.length > 0 && (
        <Group title="Saved sets">
          {savedSets.map((set) =>
            option({ kind: "set", id: set.id }, { icon: ListMusic, title: set.name, detail: trackCount(set.track_count) })
          )}
        </Group>
      )}
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className={EYEBROW_CLASS}>{title}</p>
      <div className="grid gap-1.5 sm:grid-cols-2">{children}</div>
    </div>
  );
}

interface OptionProps {
  value: string;
  icon: typeof Disc3;
  title: string;
  detail: string;
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
}

function Option({ value, icon: Icon, title, detail, checked, disabled, onChange }: OptionProps) {
  return (
    <label
      className={cn(
        "relative flex min-w-0 items-start gap-2.5 rounded-xl border px-3 py-2.5 transition-colors",
        "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#a855f7]/50",
        checked ? "border-[#a855f7]/60 bg-[#a855f7]/12" : "border-border bg-zinc-950/60",
        disabled ? "opacity-50" : !checked && "hover:border-[#a855f7]/35 hover:bg-[#a855f7]/5"
      )}
    >
      <input
        type="radio"
        name="perform-set"
        value={value}
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        className="absolute inset-0 cursor-pointer appearance-none rounded-xl opacity-0 disabled:cursor-not-allowed"
      />
      <Icon className={cn("mt-0.5 size-4 flex-shrink-0", checked ? "text-[#c084fc]" : "text-muted-foreground")} />
      <span className="min-w-0">
        <span className={cn("block truncate text-sm font-semibold", checked ? "text-[#c084fc]" : "text-foreground")}>{title}</span>
        <span className="block truncate text-xs text-muted-foreground">{detail}</span>
      </span>
    </label>
  );
}
