"use client";

import { Menu } from "@base-ui/react/menu";
import { ArrowUpFromLine, Ban, Infinity as InfinityIcon, ListPlus, Snowflake } from "lucide-react";
import { Artwork } from "@/components/artwork";
import { CamelotBadge } from "@/components/mix-badges";
import type { Grave, ReviveTarget } from "@/lib/graveyard/archive";
import { formatGigDate } from "@/lib/gigs/model";
import { REKORDBOX_ID_PREFIX } from "@/lib/rekordbox/enrich";
import { EYEBROW_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

export type ReviveAction = { type: "thaw" } | { type: "always" } | { type: "never" } | { type: "pool"; gig: ReviveTarget };

const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n}×`);

/** The epitaph: what happened, how often, and the night it last did. */
export function epitaph(grave: Grave): string {
  const last = grave.gigs[0];
  switch (grave.reason) {
    case "iced":
      return grave.count === 1 ? `Iced in Dig for ${last}` : `Iced in Dig for ${grave.count} gigs`;
    case "skipped":
      return `Skipped ${times(grave.count)} · ${last}`;
    case "never_played":
      return grave.count === 1 ? `In the pool for ${last}, never played` : `In ${grave.count} pools, never played`;
  }
}

const ITEM_CLASS =
  "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm text-foreground outline-none data-[highlighted]:bg-[#a855f7]/15 data-[highlighted]:text-[#d8b4fe]";

/**
 * One track in the graveyard: a headstone with its cover (faded until you
 * hover, focus or bring it back), title, artist, BPM/key and epitaph, and a
 * "Bring back" menu — thaw the ice, always play, add it to an upcoming gig's
 * pool — or lay it to rest on the never-play list. A track that's back in an
 * upcoming gig's pool or bench says where.
 */
export function Headstone({ grave, targets, busy, onRevive }: { grave: Grave; targets: ReviveTarget[]; busy: boolean; onRevive: (action: ReviveAction) => void }) {
  const { track } = grave;
  const risen = targets.filter((gig) => grave.back_in.includes(gig.id));
  const open = targets.filter((gig) => !grave.back_in.includes(gig.id));
  // A Rekordbox track no search matched has no Spotify id, and pools need one.
  const poolable = !track.spotify_id.startsWith(REKORDBOX_ID_PREFIX);
  return (
    <li
      className={cn(
        "group/grave relative flex flex-col items-center gap-2 rounded-t-[3rem] rounded-b-lg border px-3 pt-4 pb-3 text-center transition-[border-color,box-shadow,transform] duration-300 motion-reduce:transition-none",
        "focus-within:-translate-y-0.5 hover:-translate-y-0.5 motion-reduce:hover:translate-y-0 motion-reduce:focus-within:translate-y-0",
        "border-white/10 hover:border-white/20"
      )}
      style={cohesiveSurfaceStyle()}
      data-grave={grave.reason}
      data-risen={risen.length > 0 || undefined}
      aria-label={`${track.title} by ${track.artist}: ${epitaph(grave)}`}
    >
      <Artwork
        src={track.artwork_url}
        className={cn(
          "size-16 rounded-full opacity-55 grayscale transition-[filter,opacity] duration-500 motion-reduce:transition-none",
          "group-hover/grave:opacity-100 group-hover/grave:grayscale-0 group-focus-within/grave:opacity-100 group-focus-within/grave:grayscale-0"
        )}
      />
      <div className="w-full min-w-0">
        <p className="line-clamp-2 text-sm font-semibold leading-snug text-foreground" title={track.title}>
          {track.title}
        </p>
        <p className="truncate text-xs text-muted-foreground">{track.artist}</p>
      </div>
      <p className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-muted-foreground">
        {track.bpm != null && <span>{Math.round(track.bpm)} BPM</span>}
        {track.camelot && <CamelotBadge label={track.camelot} />}
      </p>
      <p className="text-[11px] leading-snug text-foreground/60">{epitaph(grave)}</p>
      {risen.length > 0 && (
        <p className="text-[11px] font-medium text-emerald-300/90">{risen.length === 1 ? `In ${risen[0].name}’s pool` : `In ${risen.length} upcoming pools`}</p>
      )}
      <Menu.Root>
        <Menu.Trigger
          disabled={busy}
          aria-label={`Bring back ${track.title}`}
          className="mt-auto inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-white/10 px-2.5 text-xs font-semibold text-foreground/80 transition-colors hover:border-[#a855f7]/40 hover:text-[#d8b4fe] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50 disabled:opacity-40 data-[popup-open]:border-[#a855f7]/40 data-[popup-open]:text-[#d8b4fe] sm:min-h-8"
        >
          <ArrowUpFromLine className="size-3.5" />
          Bring back
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner sideOffset={6} align="center" collisionPadding={12} className="z-[250]">
            <Menu.Popup className="min-w-64 max-w-[calc(100vw-1.5rem)] rounded-xl border border-border bg-popover p-1.5 shadow-2xl outline-none">
              {grave.reason === "iced" && (
                <Menu.Item className={ITEM_CLASS} onClick={() => onRevive({ type: "thaw" })}>
                  <Snowflake className="size-4 flex-shrink-0 text-sky-300" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block">Clear the ice</span>
                    <span className="block text-[11px] text-muted-foreground">Digs stop steering away from it</span>
                  </span>
                </Menu.Item>
              )}
              <Menu.Item className={ITEM_CLASS} onClick={() => onRevive({ type: "always" })}>
                <InfinityIcon className="size-4 flex-shrink-0 text-emerald-300" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block">Always play</span>
                  <span className="block text-[11px] text-muted-foreground">Digs and the bench lean toward it</span>
                </span>
              </Menu.Item>
              {open.length > 0 && !poolable && (
                <div className="mt-1 border-t border-border/60">
                  <p className="max-w-72 pt-2 pr-2.5 pb-1.5 pl-9 text-[11px] leading-snug text-muted-foreground">
                    Not on Spotify, so it can’t join a gig’s pool. Add it to a set in the Set Planner.
                  </p>
                </div>
              )}
              {open.length > 0 && poolable && (
                <Menu.Group className="mt-1 border-t border-border/60 pt-1">
                  <Menu.GroupLabel className={cn(EYEBROW_CLASS, "px-2.5 pt-1.5 pb-1")}>Add to a gig’s pool</Menu.GroupLabel>
                  {open.map((gig) => (
                    <Menu.Item key={gig.id} className={ITEM_CLASS} onClick={() => onRevive({ type: "pool", gig })}>
                      <ListPlus className="size-4 flex-shrink-0 text-[#c084fc]" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate">{gig.name}</span>
                      {gig.gig_date && <span className="flex-shrink-0 text-[11px] text-muted-foreground">{formatGigDate(gig.gig_date)}</span>}
                    </Menu.Item>
                  ))}
                </Menu.Group>
              )}
              <div className="mt-1 border-t border-border/60 pt-1">
                <Menu.Item className={ITEM_CLASS} onClick={() => onRevive({ type: "never" })}>
                  <Ban className="size-4 flex-shrink-0 text-rose-300" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block">Never play again</span>
                    <span className="block text-[11px] text-muted-foreground">Lay it to rest: digs and recommendations leave it out</span>
                  </span>
                </Menu.Item>
              </div>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </li>
  );
}
