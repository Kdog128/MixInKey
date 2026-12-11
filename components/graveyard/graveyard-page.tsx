"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2 } from "lucide-react";
import { Artwork } from "@/components/artwork";
import { Headstone, type ReviveAction } from "@/components/graveyard/headstone";
import { LIST_LOOK, TrackMarkMenu } from "@/components/graveyard/track-mark-menu";
import { PageHeader } from "@/components/page-header";
import { toast } from "@/components/ui/toast";
import { PLOT_ORDER, type Grave, type GraveReason, type GraveyardArchive } from "@/lib/graveyard/archive";
import { bringBack, fetchArchive, markInput, setMark, useGraveyard } from "@/lib/graveyard/client";
import { LIST_COPY, type TrackList, type TrackMark } from "@/lib/graveyard/model";
import { COHESIVE_INNER_CARD_CLASS, EYEBROW_CLASS, PAGE_CONTENT_CLASS, PAGE_SECTION_CARD_CLASS, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const PLOTS: Record<GraveReason, { title: string; hint: string }> = {
  iced: { title: "Iced", hint: "You 🧊’d these in Dig." },
  skipped: { title: "Skipped at the decks", hint: "Planned, then passed over mid-set." },
  never_played: { title: "Never played", hint: "Made the pool, never the set." },
};

const LIST_EMPTY: Record<TrackList, string> = {
  always: "Nothing yet. Choose Always play from a track’s list menu (⋮) on any track card, or bring one back from below.",
  never: "Nothing yet. Choose Never play again from a track’s list menu (⋮) on any track card, or lay one to rest from below.",
};

/**
 * `/review/graveyard`: the never-play and always-play lists (each track's
 * mark editable in place), then the graveyard itself — every track iced,
 * skipped or never played, as headstones in three plots under a slow fog
 * (still with reduced motion), each one a "Bring back" away from the next
 * gig.
 */
export function GraveyardPage() {
  const { lists, loaded } = useGraveyard();
  const [archive, setArchive] = useState<GraveyardArchive | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // The archive follows the lists: a mark made here (or anywhere on the page) moves a grave.
  useEffect(() => {
    if (!loaded) return;
    fetchArchive().then(
      (next) => {
        setArchive(next);
        setError(null);
      },
      (err: Error) => setError(err.message)
    );
  }, [lists, loaded]);

  async function revive(grave: Grave, action: ReviveAction) {
    const { track } = grave;
    setBusy(track.spotify_id);
    try {
      if (action.type === "always" || action.type === "never") {
        await setMark(markInput(track), action.type, "graveyard");
      } else if (action.type === "thaw") {
        const result = await bringBack({ action: "thaw", spotify_id: track.spotify_id });
        setArchive(result.archive);
        toast({ title: `${track.title} is thawed`, description: "Digs stop steering away from it." });
      } else {
        const result = await bringBack({ action: "pool", gig_id: action.gig.id, track });
        setArchive(result.archive);
        toast({
          title: result.added ? `${track.title} is back in ${action.gig.name}’s pool` : result.benched ? `${track.title} is on ${action.gig.name}’s bench` : `${track.title} is already in ${action.gig.name}`,
          description: result.benched ? "The pool is full, so it waits at the top of the bench." : undefined,
        });
      }
    } catch (err) {
      toast({ title: "Couldn’t bring it back", description: err instanceof Error ? err.message : undefined, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "max-w-5xl gap-4")}>
        <Link href="/review" className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-[#c084fc]">
          <ArrowLeft className="size-3.5" />
          Review
        </Link>
        <PageHeader icon="star" title="Track graveyard" description="Tracks you iced, skipped at the decks or never played. Bring one back for the next gig, or lay it to rest for good." />
        <div className="grid gap-4 md:grid-cols-2">
          {(["always", "never"] as const).map((list) => (
            <ListCard key={list} list={list} marks={lists[list]} loaded={loaded} />
          ))}
        </div>
        <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-6")} style={cohesiveCardStyle()} aria-labelledby="graveyard-title">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="graveyard-title" className="text-sm font-semibold tracking-wide text-foreground">
              The graveyard
            </h2>
            {archive && archive.graves.length > 0 && <p className="text-xs text-muted-foreground">{restingLine(archive.graves)}</p>}
          </div>
          {error ? (
            <p className="py-6 text-center text-sm text-red-400">{error}</p>
          ) : !archive ? (
            <Loader2 className="mx-auto my-8 size-6 animate-spin text-muted-foreground" aria-label="Loading the graveyard" />
          ) : archive.graves.length === 0 ? (
            <p className="mx-auto max-w-md py-8 text-center text-sm text-muted-foreground">
              Nothing rests here yet. Tracks you ice in Dig, skip at the decks or leave unplayed in a pool land here after you play a set.
            </p>
          ) : (
            PLOT_ORDER.map((reason) => {
              const graves = archive.graves.filter((grave) => grave.reason === reason);
              return graves.length === 0 ? null : (
                <section key={reason} aria-labelledby={`plot-${reason}`} className="relative isolate" data-plot={reason}>
                  <div className="mb-3 flex flex-wrap items-baseline gap-x-2">
                    <h3 id={`plot-${reason}`} className={cn(EYEBROW_CLASS, "text-foreground/80")}>
                      {PLOTS[reason].title} · {graves.length}
                    </h3>
                    <p className="text-xs text-muted-foreground">{PLOTS[reason].hint}</p>
                  </div>
                  <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-label={PLOTS[reason].title}>
                    {graves.map((grave) => (
                      <Headstone key={grave.track.spotify_id} grave={grave} targets={archive.targets} busy={busy === grave.track.spotify_id} onRevive={(action) => void revive(grave, action)} />
                    ))}
                  </ul>
                  <div aria-hidden="true" className="graveyard-fog pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-24" />
                </section>
              );
            })
          )}
        </section>
      </div>
    </main>
  );
}

function restingLine(graves: Grave[]): string {
  const risen = graves.filter((grave) => grave.back_in.length > 0).length;
  const resting = graves.length - risen;
  return [`${resting} ${resting === 1 ? "track rests" : "tracks rest"} here`, risen ? `${risen} back in a pool` : null].filter(Boolean).join(" · ");
}

function ListCard({ list, marks, loaded }: { list: TrackList; marks: TrackMark[]; loaded: boolean }) {
  const look = LIST_LOOK[list];
  return (
    <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-3")} style={cohesiveCardStyle()} aria-labelledby={`list-${list}`} data-list={list}>
      <h2 id={`list-${list}`} className="flex items-center gap-2 text-sm font-semibold tracking-wide text-foreground">
        <look.icon className={cn("size-4", look.text)} aria-hidden="true" />
        {LIST_COPY[list].label}
        {marks.length > 0 && <span className="text-xs font-normal text-muted-foreground">{marks.length}</span>}
      </h2>
      {!loaded ? (
        <Loader2 className="mx-auto my-4 size-5 animate-spin text-muted-foreground" aria-label="Loading" />
      ) : marks.length === 0 ? (
        <p className="text-xs leading-relaxed text-muted-foreground">{LIST_EMPTY[list]}</p>
      ) : (
        <ul className="flex flex-col gap-1.5" aria-label={LIST_COPY[list].label}>
          {marks.map((mark) => (
            <ListRow key={mark.spotify_id ?? mark.track_key} mark={mark} />
          ))}
        </ul>
      )}
    </section>
  );
}

function ListRow({ mark }: { mark: TrackMark }) {
  const track = mark.track as { artwork_url?: string | null; bpm?: number | null; camelot?: string | null; mix?: string | null };
  return (
    <li className={cn(COHESIVE_INNER_CARD_CLASS, "flex items-center gap-3 px-2.5 py-2")} style={cohesiveSurfaceStyle()}>
      <Artwork src={track.artwork_url ?? null} className="size-9 rounded-md" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">{mark.title}</p>
        <p className="truncate text-xs text-muted-foreground">{mark.artist}</p>
      </div>
      <TrackMarkMenu
        track={markInput({ spotify_id: mark.spotify_id, title: mark.title, artist: mark.artist, mix: track.mix, artwork_url: track.artwork_url, bpm: track.bpm, camelot: track.camelot })}
        context="graveyard"
      />
    </li>
  );
}
