"use client";

/**
 * Recommended Next on the Set Planner: one track to play after the last track
 * of the set, from the recommendation engine (`lib/recs/`, the same one behind
 * What's Next) with every track in the set left out, in any release. The dice
 * steps through the engine's picks, then asks for more (`widen`, excluding
 * every pick shown).
 *
 * Key exports: `SetlistRecommendedNext`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dices, ListPlus, Loader2, Sparkles } from "lucide-react";
import { CompatibleTrackRow } from "@/components/compatible-track-row";
import { NextTrackEvidence } from "@/components/next-track-evidence";
import { parseMusicalKeyString } from "@/lib/camelot";
import type { NextTrackOutcome, NextTrackPick, NextTrackSeed } from "@/lib/recs/next-track";
import type { SetlistTrack } from "@/lib/setlist";
import { COHESIVE_INNER_CARD_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** Energy Arc drags change the last track's BPM every frame: wait for the set to settle. */
const REQUEST_DEBOUNCE_MS = 300;

type SetSoFar = Array<Pick<SetlistTrack, "spotify_id" | "name" | "artist">>;

interface NextTrackRequest {
  track2: NextTrackSeed;
  /** Every track in the set: never suggested again, in any release. */
  set_so_far: SetSoFar;
  /** Picks already shown, on a re-roll. */
  exclude_spotify_ids: string[];
  widen?: boolean;
}

async function fetchNextTracks(body: NextTrackRequest): Promise<NextTrackOutcome> {
  const res = await fetch("/api/recommendations/next-track", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error("Next track request failed");
  return (await res.json()) as NextTrackOutcome;
}

function lastTrackCamelot(track: SetlistTrack): string | null {
  if (track.camelot_label?.trim()) return track.camelot_label.trim();
  const parsed = track.musical_key ? parseMusicalKeyString(track.musical_key) : null;
  return parsed?.label ?? null;
}

interface SetlistRecommendedNextProps {
  lastTrack: SetlistTrack;
  /** The whole set, which picks never repeat. */
  setTracks: SetSoFar;
  onAdd: (track: NextTrackPick) => void;
  adding?: boolean;
}

export function SetlistRecommendedNext({
  lastTrack,
  setTracks,
  onAdd,
  adding = false,
}: SetlistRecommendedNextProps) {
  const [fetching, setFetching] = useState(false);
  /** The engine's answer and the request it answers: picks for an older set or BPM are never shown. */
  const [loaded, setLoaded] = useState<{ request: NextTrackRequest; result: NextTrackOutcome | null } | null>(null);
  const [index, setIndex] = useState(0);
  /** Every pick shown for this set, so re-rolls bring new ones. */
  const seenRef = useRef(new Set<string>());
  const loadIdRef = useRef(0);

  const camelot = lastTrackCamelot(lastTrack);
  const { spotify_id, name, artist, album, bpm } = lastTrack;
  // A stable key, so reordering the set (or a new array of the same tracks) doesn't refetch.
  const setKey = useMemo(
    () => JSON.stringify(setTracks.map(({ spotify_id, name, artist }) => ({ spotify_id, name, artist })).sort((a, b) => a.spotify_id.localeCompare(b.spotify_id))),
    [setTracks]
  );
  const request = useMemo<NextTrackRequest | null>(
    () =>
      spotify_id && camelot && bpm != null
        ? { track2: { spotify_id, camelot, bpm, name, artist, album }, set_so_far: JSON.parse(setKey) as SetSoFar, exclude_spotify_ids: [] }
        : null,
    [spotify_id, camelot, bpm, name, artist, album, setKey]
  );

  /** Shows what `fetchPicks` returns for `forRequest`, unless a newer load has started since. */
  const load = useCallback(async (forRequest: NextTrackRequest, fetchPicks: () => Promise<NextTrackOutcome>) => {
    const id = ++loadIdRef.current;
    setFetching(true);
    const next = await fetchPicks().catch(() => null);
    if (id !== loadIdRef.current) return;
    for (const track of next?.tracks ?? []) seenRef.current.add(track.spotify_id);
    setLoaded({ request: forRequest, result: next });
    setIndex(0);
    setFetching(false);
  }, []);

  useEffect(() => {
    seenRef.current = new Set();
    loadIdRef.current++; // picks for the previous set are stale
    if (!request) return;
    const timer = setTimeout(() => void load(request, () => fetchNextTracks(request)), REQUEST_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [request, load]);

  // From the moment the set or BPM changes, through the debounce and the request, show loading.
  const loading = fetching || loaded?.request !== request;
  const result = loaded?.result ?? null;
  const picks = result?.tracks ?? [];
  const suggestion = picks[index] ?? null;
  const emptyMessage = result
    ? (result.empty?.message ?? "No compatible tracks found yet.")
    : "Couldn’t load suggestions. Check your connection and try again.";

  function handleReroll() {
    if (index + 1 < picks.length) {
      setIndex(index + 1);
      return;
    }
    if (!request) return;
    void load(request, async () => {
      // The set this re-roll is for: a later set gets a new one, which a late answer mustn't clear.
      const seen = seenRef.current;
      const shown = [...seen];
      const widened = { ...request, widen: true };
      const next = await fetchNextTracks({
        ...widened,
        exclude_spotify_ids: [...request.exclude_spotify_ids, ...shown],
      });
      if (next.tracks.length > 0 || shown.length === 0) return next;
      // Every verified pick has been shown: start the cycle again.
      seen.clear();
      return fetchNextTracks(widened);
    });
  }

  return (
    <div
      className={cn(COHESIVE_INNER_CARD_CLASS, "mt-4 px-4 py-3 flex flex-col gap-3")}
      style={cohesiveSurfaceStyle()}
    >
      <div className="flex items-start gap-2.5">
        <Sparkles className="size-5 text-[#a855f7] flex-shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold tracking-wide text-foreground">
              Recommended Next
            </h3>
            <span className="group/next-reroll relative ml-auto inline-flex">
              <button
                type="button"
                onClick={handleReroll}
                disabled={!request || loading || adding}
                aria-label="Get a different suggestion"
                className="inline-flex rounded-md p-1.5 text-muted-foreground transition-[color,filter] hover:text-white hover:drop-shadow-[0_0_8px_rgba(168,85,247,0.85)] disabled:pointer-events-none disabled:opacity-40 disabled:grayscale focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
              >
                <Dices className="size-5" aria-hidden="true" />
              </button>
              <span
                role="tooltip"
                className="pointer-events-none absolute top-[calc(100%+6px)] right-0 z-50 w-max rounded-md border border-border bg-popover px-2.5 py-1.5 text-[11px] text-popover-foreground shadow-lg opacity-0 invisible transition-opacity duration-150 group-hover/next-reroll:visible group-hover/next-reroll:opacity-100"
              >
                Get a different suggestion
              </span>
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground/80 mt-0.5 leading-snug">
            Best mix after {lastTrack.name}
          </p>
        </div>
      </div>

      {!request ? (
        <p className="text-xs text-muted-foreground/70 text-center py-4">
          The last track needs BPM and key before we can recommend what follows.
        </p>
      ) : loading ? (
        <div className="flex items-center justify-center gap-2 py-6 text-xs text-muted-foreground">
          <Loader2 className="size-4 animate-spin text-[#a855f7]" />
          Finding next tracks…
        </div>
      ) : !suggestion ? (
        <p className="text-xs text-muted-foreground/70 text-center py-4">{emptyMessage}</p>
      ) : (
        <CompatibleTrackRow
          track={suggestion}
          from={lastTrack}
          detail={<NextTrackEvidence reason={suggestion.reason} source={suggestion.source} sources={suggestion.sources} links={suggestion.links} />}
          actions={
            <button
              type="button"
              onClick={() => onAdd(suggestion)}
              disabled={adding}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#a855f7]/30 bg-[#a855f7]/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#c084fc] transition-[colors,box-shadow,border-color] hover:border-[#a855f7]/50 hover:bg-[#a855f7]/20 hover:shadow-[0_0_16px_rgba(168,85,247,0.4)] disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {adding ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <ListPlus className="size-3.5" />
              )}
              Add to Set
            </button>
          }
        />
      )}
    </div>
  );
}
