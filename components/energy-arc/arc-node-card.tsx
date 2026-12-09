import { CamelotWheel } from "@/components/camelot-wheel";
import { TransitionBadge } from "@/components/mix-badges";
import { parseMusicalKeyString } from "@/lib/camelot";
import type { MixBadge } from "@/lib/mix-badges";
import type { SetlistTrack } from "@/lib/setlist";

function keyOf(track: SetlistTrack | null) {
  if (!track) return null;
  return parseMusicalKeyString(track.camelot_label ?? track.musical_key ?? "");
}

/**
 * The card over an Energy Arc cover (hover, focus or tap): the track, its
 * outgoing mix badge and a glowing mini Camelot wheel with this key and the
 * next one. While the cover is dragged it shrinks to the live BPM readout.
 */
export function ArcNodeCard({
  track,
  next,
  badge,
  position,
  dragging,
}: {
  track: SetlistTrack;
  next: SetlistTrack | null;
  badge: MixBadge | null;
  position: number;
  dragging: boolean;
}) {
  const adjusted = track.original_bpm != null && track.bpm != null && track.original_bpm !== track.bpm;

  if (dragging) {
    return (
      <div className="rounded-lg border border-[#a855f7]/50 bg-popover px-3 py-2 text-popover-foreground shadow-2xl">
        <p className="font-mono text-base font-semibold tabular-nums">{track.bpm} BPM</p>
        <p className="mt-0.5 text-[11px] text-muted-foreground">
          {adjusted ? `Original ${track.original_bpm} · ` : ""}Release to set
        </p>
      </div>
    );
  }

  const keyA = keyOf(track);
  const keyB = keyOf(next);

  return (
    <div data-arc-card className="flex w-[17rem] items-center gap-3 rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-2xl">
      <div className="min-w-0 flex-1">
        <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">Track {position}</p>
        <p className="mt-0.5 truncate text-sm font-semibold leading-snug">{track.name}</p>
        <p className="truncate text-xs text-muted-foreground">{track.artist}</p>
        <p className="mt-1.5 font-mono text-xs text-foreground/90">
          {track.bpm ?? "—"} BPM · {keyA?.label ?? track.musical_key ?? "—"}
        </p>
        {adjusted && <p className="font-mono text-[10px] text-muted-foreground">Original {track.original_bpm} BPM</p>}
        {next ? (
          badge ? (
            <div className="mt-2">
              <p className="mb-1 text-[10px] uppercase tracking-widest text-muted-foreground">Into {position + 1}</p>
              <TransitionBadge from={track} to={next} variant="compact" />
            </div>
          ) : (
            <p className="mt-2 text-[11px] text-muted-foreground">No BPM or key for the next mix</p>
          )
        ) : (
          <p className="mt-2 text-[11px] text-muted-foreground">Last track</p>
        )}
      </div>
      {keyA && <CamelotWheel keyA={keyA} keyB={keyB} compact glow className="w-24 flex-shrink-0" />}
    </div>
  );
}
