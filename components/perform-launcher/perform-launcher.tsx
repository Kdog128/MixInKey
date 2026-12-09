"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Loader2 } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { PerformSession, type PerformSet } from "@/components/perform-launcher/perform-session";
import { SetPicker, type SavedSetOption } from "@/components/perform-launcher/set-picker";
import { fetchGigs } from "@/lib/gigs/client";
import { localIsoDate, splitGigsByDate, type Gig } from "@/lib/gigs/model";
import { performHref, performPickKey, type PerformPick } from "@/lib/perform-pick";
import { normalizeSetlistTrack, parseSetlistTracks, SETLIST_STORAGE_KEY, type SetlistTrack } from "@/lib/setlist";
import { visitorFetch } from "@/lib/visitor-id";
import { PAGE_CONTENT_CLASS, PAGE_SECTION_CARD_CLASS, cohesiveCardStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

type Loaded = { key: string } & ({ set: PerformSet } | { error: string });

function subscribeToStorage(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

/** The Set Planner's working set, kept current across tabs; null until the browser has read it. */
function useWorkingSet(): SetlistTrack[] | null {
  const raw = useSyncExternalStore(subscribeToStorage, () => localStorage.getItem(SETLIST_STORAGE_KEY), () => undefined);
  return useMemo(() => (raw === undefined ? null : parseSetlistTracks(raw)), [raw]);
}

async function fetchSavedSet(id: string): Promise<{ name: string; tracks: SetlistTrack[] }> {
  const res = await visitorFetch(`/api/setlists/${encodeURIComponent(id)}`);
  const data = (await res.json().catch(() => ({}))) as { name?: string; tracks?: SetlistTrack[]; error?: string };
  if (!res.ok) throw new Error(data.error ?? "Couldn't load the set");
  return { name: data.name ?? "Saved set", tracks: (data.tracks ?? []).map(normalizeSetlistTrack) };
}

/**
 * `/perform` until full-screen Perform mode exists: pick the working set, a
 * gig or a saved set, connect a controller, and follow the set live. The
 * choice lives in the URL (`lib/perform-pick.ts`) so the Set Planner and gig
 * pages can open it preselected.
 */
export function PerformLauncher({ initialPick, workingSetName }: { initialPick: PerformPick | null; workingSetName: string | null }) {
  const [pick, setPick] = useState(initialPick);
  const workingSet = useWorkingSet();
  const [gigs, setGigs] = useState<Gig[] | null>(null);
  const [savedSets, setSavedSets] = useState<SavedSetOption[] | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    document.title = "Perform | MixInKey";
    // Gigs and saved sets are optional extras here: if the database can't serve them, the group just doesn't show.
    fetchGigs()
      .then((list) => {
        const { upcoming, past } = splitGigsByDate(list, localIsoDate());
        setGigs([...upcoming, ...past]);
      })
      .catch(() => setGigs([]));
    visitorFetch("/api/setlists")
      .then((res) => (res.ok ? res.json() : { setlists: [] }))
      .then((data: { setlists?: SavedSetOption[] }) => setSavedSets(data.setlists ?? []))
      .catch(() => setSavedSets([]));
  }, []);

  const key = pick ? performPickKey(pick) : null;

  useEffect(() => {
    if (!pick || !key || workingSet == null) return;
    if (pick.kind === "gig" && gigs == null) return;
    let cancelled = false;
    const done = (result: { set: PerformSet } | { error: string }) => !cancelled && setLoaded({ key, ...result });

    (async () => {
      if (pick.kind === "local") {
        if (workingSet.length === 0) return done({ error: "The Set Planner's working set is empty. Add tracks there first." });
        return done({ set: { title: workingSetName ?? "Working set", source: "Set Planner · working set", tracks: workingSet, editable: true } });
      }
      if (pick.kind === "set") {
        const saved = await fetchSavedSet(pick.id);
        return done({ set: { title: saved.name, source: "Saved set", tracks: saved.tracks, editable: false } });
      }
      const gig = gigs?.find((g) => g.id === pick.id);
      if (!gig) return done({ error: "That gig isn't in this browser's gigs." });
      const linked = gig.sets[0];
      if (!linked) return done({ error: `${gig.name} has no set linked yet. Link one on the gig page.` });
      const saved = await fetchSavedSet(linked.id);
      done({ set: { title: saved.name, source: `Gig · ${gig.name}`, tracks: saved.tracks, editable: false } });
    })().catch((err: unknown) => done({ error: err instanceof Error ? err.message : "Couldn't load the set" }));

    return () => {
      cancelled = true;
    };
  }, [pick, key, workingSet, gigs, workingSetName]);

  function select(next: PerformPick) {
    setPick(next);
    window.history.replaceState(null, "", performHref(next, next.kind === "local" ? workingSetName : null));
  }

  const current = loaded && loaded.key === key ? loaded : null;
  const ready = workingSet != null && gigs != null && savedSets != null;

  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "gap-4")}>
        <PageHeader
          icon="audio-lines"
          title="Perform"
          description="Pick a set and connect your controller: now playing follows your decks."
        />

        <section className={PAGE_SECTION_CARD_CLASS} style={cohesiveCardStyle()} aria-label="Choose a set">
          {ready ? (
            <SetPicker
              workingSet={{ name: workingSetName, trackCount: workingSet.length }}
              gigs={gigs}
              savedSets={savedSets}
              selected={key}
              onSelect={select}
            />
          ) : (
            <div className="flex justify-center py-8">
              <Loader2 className="size-5 animate-spin text-muted-foreground" aria-label="Loading your sets" />
            </div>
          )}
        </section>

        {pick && !current && ready && (
          <div className="flex justify-center py-6">
            <Loader2 className="size-5 animate-spin text-muted-foreground" aria-label="Loading the set" />
          </div>
        )}
        {current && "error" in current && (
          <p className="text-center text-sm text-muted-foreground" role="status">
            {current.error}
          </p>
        )}
        {current && "set" in current && <PerformSession key={current.key} set={current.set} />}
      </div>
    </main>
  );
}
