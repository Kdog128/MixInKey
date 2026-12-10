"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Blend, DatabaseZap, Loader2, Plus, Trash2, Wand2 } from "lucide-react";
import { Artwork, PartChip } from "@/components/mashups/mashup-match";
import { isGigsUnavailable } from "@/lib/gigs/client";
import { formatSemitones } from "@/lib/key-shift";
import { deleteIdea, fetchIdeas } from "@/lib/mashups/client";
import type { IdeaTrack, MashupIdea } from "@/lib/mashups/model";
import { shiftedVocalKey } from "@/lib/mashups/rank";
import { studioTaskHref } from "@/lib/rmx/moments";
import { COHESIVE_INNER_CARD_CLASS, PAGE_SECTION_CARD_CLASS, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const task = (t: IdeaTrack) => ({ title: t.title, artist: t.artist, bpm: t.bpm, key: t.camelot });

function Half({ role, track }: { role: string; track: IdeaTrack }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <Artwork track={track} className="size-10" />
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">{role}</p>
        <p className="truncate text-sm font-medium text-foreground">{track.title}</p>
        <p className="truncate text-xs text-muted-foreground">
          {track.artist}
          {track.bpm != null && ` · ${track.bpm}`}
          {track.camelot && ` · ${track.camelot}`}
        </p>
      </div>
    </div>
  );
}

/** A saved idea as one card: the instrumental and the vocal side by side, the key shift, and where it's saved. */
export function MashupIdeaCard({ idea, onDelete, gigId }: { idea: MashupIdea; onDelete: () => void; /** The gig whose page shows it (its name is left out). */ gigId?: string }) {
  const { instrumental, vocal, key_shift } = idea;
  const gap = instrumental.bpm != null && vocal.bpm != null ? Math.round(vocal.bpm - instrumental.bpm) : null;
  const where = [idea.gig_id !== gigId && idea.gig_name, idea.setlist_name && `set “${idea.setlist_name}”`].filter(Boolean).join(" and ");
  const facts = [
    key_shift ? [`Vocal ${formatSemitones(key_shift)}`, shiftedVocalKey(vocal.camelot, key_shift)].filter(Boolean).join(" → ") : "No key shift",
    gap != null && (gap === 0 ? "same tempo" : `${Math.abs(gap)} BPM apart`),
    where && `Saved to ${where}`,
  ].filter(Boolean);

  return (
    <li className={cn(COHESIVE_INNER_CARD_CLASS, "flex flex-col gap-3 px-4 py-3")} style={cohesiveSurfaceStyle()}>
      <div className="flex flex-col gap-2 sm:grid sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-center sm:gap-3">
        <Half role="Instrumental" track={instrumental} />
        {/* Under the 40 px artwork on phones, between the halves from sm up. */}
        <span className="ml-2 flex size-6 items-center justify-center rounded-full border border-[#a855f7]/40 bg-[#a855f7]/10 text-[#c084fc] sm:ml-0" aria-label="with">
          <Plus className="size-3.5" />
        </span>
        <Half role="Vocal" track={vocal} />
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <PartChip part={vocal.part} />
        <PartChip part={instrumental.part} />
        <p className="min-w-0 text-xs text-muted-foreground">{facts.join(" · ")}</p>
        <span className="ml-auto flex items-center gap-3">
          <Link
            href={studioTaskHref({ mode: "mashup", source: "mashups", a: task(vocal), b: task(instrumental), note: `${vocal.title}'s vocal over ${instrumental.title}.` })}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#c084fc] hover:underline"
          >
            <Wand2 className="size-3.5" />
            Open in Studio
          </Link>
          <button
            type="button"
            onClick={onDelete}
            aria-label={`Remove the idea ${vocal.title} over ${instrumental.title}`}
            className="rounded-md p-1 text-muted-foreground transition-colors hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
          >
            <Trash2 className="size-3.5" />
          </button>
        </span>
      </div>
      {idea.note && <p className="text-xs text-foreground/80">“{idea.note}”</p>}
    </li>
  );
}

/** Ideas with removal, newest first. `onRemoved` gets the id, so the parent drops it from its latest list. */
export function MashupIdeaList({ ideas, onRemoved, gigId }: { ideas: MashupIdea[]; onRemoved: (id: string) => void; gigId?: string }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <ul className="flex flex-col gap-2" aria-label="Mashup ideas">
        {ideas.map((idea) => (
          <MashupIdeaCard
            key={idea.id}
            idea={idea}
            gigId={gigId}
            onDelete={() => {
              setError(null);
              deleteIdea(idea.id)
                .then(() => onRemoved(idea.id))
                .catch((err: unknown) => setError(err instanceof Error ? err.message : "Couldn't remove the idea"));
            }}
          />
        ))}
      </ul>
      {error && <p className="text-sm text-red-400">{error}</p>}
    </>
  );
}

/** The gig page's mashup ideas: saved to the gig or to its linked set. */
export function GigMashupIdeasCard({
  gigId,
  setIds,
}: {
  gigId: string;
  /** The gig's linked sets; linking or unlinking one reloads the list. */
  setIds: readonly string[];
}) {
  const setKey = setIds.join(",");
  const [ideas, setIdeas] = useState<MashupIdea[] | null>(null);
  const [state, setState] = useState<"ready" | "unavailable" | string>("ready");

  useEffect(() => {
    let current = true;
    fetchIdeas({ gigId })
      .then((loaded) => {
        if (!current) return;
        setState("ready");
        setIdeas(loaded);
      })
      .catch((err: unknown) => {
        if (!current) return;
        setIdeas([]);
        setState(isGigsUnavailable(err) ? "unavailable" : err instanceof Error ? err.message : "Couldn't load mashup ideas");
      });
    return () => {
      current = false;
    };
  }, [gigId, setKey]);

  return (
    <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-4")} style={cohesiveCardStyle()} aria-labelledby="gig-mashups-title">
      <div className="flex items-center gap-2.5">
        <Blend className="size-5 flex-shrink-0 text-[#a855f7]" />
        <h2 id="gig-mashups-title" className="flex-1 text-sm font-semibold tracking-wide text-foreground">
          Mashup ideas
        </h2>
        <Link href={`/mashups?gig=${encodeURIComponent(gigId)}`} className="-my-1 inline-flex items-center gap-1 py-1 text-xs font-medium text-[#c084fc] hover:underline">
          Find mashups
          <ArrowRight className="size-3.5" />
        </Link>
      </div>
      {ideas == null ? (
        <Loader2 className="mx-auto my-2 size-5 animate-spin text-muted-foreground" aria-label="Loading mashup ideas" />
      ) : state === "unavailable" ? (
        <p className="flex items-start gap-2 text-sm text-muted-foreground" role="status">
          <DatabaseZap className="mt-0.5 size-4 flex-shrink-0 text-[#a855f7]" />
          Saving mashup ideas needs a database update that hasn&rsquo;t been applied to this site yet.
        </p>
      ) : state !== "ready" ? (
        <p className="text-sm text-red-400">{state}</p>
      ) : ideas.length === 0 ? (
        <p className="text-sm text-muted-foreground">No ideas yet. Find a vocal for one of your instrumentals, or a beat for a vocal, and save it to this gig or its set.</p>
      ) : (
        <MashupIdeaList ideas={ideas} onRemoved={(id) => setIdeas((current) => current && current.filter((i) => i.id !== id))} gigId={gigId} />
      )}
    </section>
  );
}
