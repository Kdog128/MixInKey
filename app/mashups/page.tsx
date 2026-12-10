"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { MashupFinder } from "@/components/mashups/mashup-finder";
import { MashupIdeaList } from "@/components/mashups/mashup-ideas";
import type { SaveTargets } from "@/components/mashups/mashup-match";
import { PageHeader } from "@/components/page-header";
import { fetchGigs, isGigsUnavailable } from "@/lib/gigs/client";
import { fetchIdeas, fetchSavedSets } from "@/lib/mashups/client";
import type { MashupIdea } from "@/lib/mashups/model";
import { EYEBROW_CLASS, PAGE_CONTENT_CLASS, PAGE_SECTION_CARD_CLASS, cohesiveCardStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

export default function MashupsPage() {
  const [targets, setTargets] = useState<SaveTargets>({ gigs: [], sets: [], initial: null });
  const [ideas, setIdeas] = useState<MashupIdea[] | null>(null);
  const [ideasNote, setIdeasNote] = useState<string | null>(null);
  /** Set once a save works: the table exists, so a slower failed load mustn't hide the list. */
  const savedOnce = useRef(false);
  const savedIds = useMemo(() => new Set((ideas ?? []).map((i) => i.id)), [ideas]);

  useEffect(() => {
    document.title = "Mashups | MixInKey";
    const gig = new URLSearchParams(window.location.search).get("gig");
    Promise.all([fetchGigs().catch(() => []), fetchSavedSets().catch(() => [])]).then(([gigs, sets]) =>
      setTargets({
        gigs: gigs.map(({ id, name }) => ({ id, name })),
        sets,
        initial: gig && gigs.some((g) => g.id === gig) ? `gig:${gig}` : null,
      })
    );
    fetchIdeas()
      // Ideas saved before the list arrived stay first; the loaded ones follow, without duplicates.
      .then((loaded) => setIdeas((current) => (current ? [...current, ...loaded.filter((l) => !current.some((c) => c.id === l.id))] : loaded)))
      .catch((err: unknown) => {
        setIdeas((current) => current ?? []);
        if (savedOnce.current) return;
        setIdeasNote(
          isGigsUnavailable(err)
            ? "Saving ideas needs a database update that hasn't been applied to this site yet. The finder works."
            : err instanceof Error
              ? err.message
              : "Couldn't load your ideas"
        );
      });
  }, []);

  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "gap-4")}>
        <PageHeader
          icon="blend"
          title="Mashups"
          description="Pick a track and find the other half: a vocal for your instrumental, or a beat for your vocal. Same key or one key shift away, within 3 BPM."
        />
        <MashupFinder
          targets={targets}
          savedIds={savedIds}
          onSaved={(idea) => {
            savedOnce.current = true;
            // A save that works means the table is there: drop an earlier load error and show the list.
            setIdeasNote(null);
            setIdeas((current) => [idea, ...(current ?? [])]);
          }}
        />
        <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-3")} style={cohesiveCardStyle()} aria-labelledby="ideas-title">
          <h2 id="ideas-title" className={EYEBROW_CLASS}>
            Saved ideas
          </h2>
          {ideas == null ? (
            <Loader2 className="mx-auto my-4 size-5 animate-spin text-muted-foreground" aria-label="Loading ideas" />
          ) : ideasNote ? (
            <p className="text-sm text-muted-foreground">{ideasNote}</p>
          ) : ideas.length === 0 ? (
            <p className="text-sm text-muted-foreground">Save a match to a gig or a set and it shows up here, and on that gig&rsquo;s page.</p>
          ) : (
            <MashupIdeaList ideas={ideas} onRemoved={(id) => setIdeas((current) => current && current.filter((i) => i.id !== id))} />
          )}
        </section>
      </div>
    </main>
  );
}
