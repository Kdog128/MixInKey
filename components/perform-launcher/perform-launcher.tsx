"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Loader2 } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { PerformSession, type PerformSet } from "@/components/perform-launcher/perform-session";
import { SetPicker, type SavedSetOption } from "@/components/perform-launcher/set-picker";
import { fetchGigs } from "@/lib/gigs/client";
import { localIsoDate, splitGigsByDate, type Gig } from "@/lib/gigs/model";
import { performHref, performPickKey, type LaunchMode, type PerformPick } from "@/lib/perform-pick";
import { getSetlistGig, normalizeSetlistTrack, parseSetlistTracks, SETLIST_STORAGE_KEY, type SetlistTrack } from "@/lib/setlist";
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
 * `/perform`, the launcher: pick the working set, a gig or a saved set,
 * connect a controller, follow the set live, and open full-screen Perform
 * mode or Chill mode on it. The choice lives in the URL
 * (`lib/perform-pick.ts`) so the Set Planner and gig pages can open it
 * preselected, and `mode=perform` / `mode=chill` reopens it after a reload.
 */
export function PerformLauncher({
  initialPick,
  startMode,
  workingSetName,
}: {
  initialPick: PerformPick | null;
  startMode: LaunchMode | null;
  workingSetName: string | null;
}) {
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
    // Gigs load first even for a set: a saved set or the working set may belong to one (its pool feeds off-plan picks).
    if (!pick || !key || workingSet == null || gigs == null) return;
    let cancelled = false;
    const done = (result: { set: PerformSet } | { error: string }) => !cancelled && setLoaded({ key, ...result });

    (async () => {
      const ofGig = (id: string | null | undefined) => (id ? (gigs.find((g) => g.id === id) ?? null) : null);
      if (pick.kind === "local") {
        if (workingSet.length === 0) return done({ error: "The Set Planner's working set is empty. Add tracks there first." });
        const link = getSetlistGig();
        return done({
          set: { title: workingSetName ?? "Working set", source: "Set Planner · working set", tracks: workingSet, editable: true, gig: ofGig(link?.id), gigId: link?.id ?? null, setlistId: null },
        });
      }
      if (pick.kind === "set") {
        const saved = await fetchSavedSet(pick.id);
        const gig = gigs.find((g) => g.sets.some((s) => s.id === pick.id)) ?? null;
        return done({ set: { title: saved.name, source: "Saved set", tracks: saved.tracks, editable: false, gig, gigId: gig?.id ?? null, setlistId: pick.id } });
      }
      const gig = ofGig(pick.id);
      if (!gig) return done({ error: "That gig isn't in this browser's gigs." });
      const linked = gig.sets[0];
      if (!linked) return done({ error: `${gig.name} has no set linked yet. Link one on the gig page.` });
      const saved = await fetchSavedSet(linked.id);
      done({ set: { title: saved.name, source: `Gig · ${gig.name}`, tracks: saved.tracks, editable: false, gig, gigId: gig.id, setlistId: linked.id } });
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
        {current && "set" in current && pick && (
          <PerformSession
            key={current.key}
            set={current.set}
            pickKey={current.key}
            startMode={initialPick != null && performPickKey(initialPick) === current.key ? startMode : null}
            href={(mode) => performHref(pick, pick.kind === "local" ? workingSetName : null, { mode })}
          />
        )}
      </div>
    </main>
  );
}
