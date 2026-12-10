"use client";

import { useRef, useState } from "react";
import { AudioLines, Loader2, Mic, Search } from "lucide-react";
import { MashupMatchRow, type SaveTargets } from "@/components/mashups/mashup-match";
import { TrackSearch, type TrackResult } from "@/components/track-search";
import { findMashups } from "@/lib/mashups/client";
import { storableImage, type FindResult, type MashupIdea, type Want } from "@/lib/mashups/model";
import { ACCENT_BUTTON_CLASS, EYEBROW_CLASS, PAGE_SECTION_CARD_CLASS, cohesiveCardStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

interface Features {
  bpm: number | null;
  camelot: { label: string } | null;
  musical_key: string | null;
  genres: string[];
}

type Picked = { track: TrackResult; features: Features | null };

const MODES: Array<{ want: Want; icon: typeof Mic; title: string; detail: string }> = [
  { want: "vocals", icon: Mic, title: "Find vocals", detail: "I have the instrumental" },
  { want: "instrumentals", icon: AudioLines, title: "Find instrumentals", detail: "I have the vocal" },
];

async function fetchFeatures(track: TrackResult): Promise<Features | null> {
  const res = await fetch("/api/spotify/features", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tracks: [track] }),
  }).catch(() => null);
  const data = (await res?.json().catch(() => null)) as { features?: Features[] } | null;
  return data?.features?.[0] ?? null;
}

/** Pick a track and what you need for it; the other half of the mashup, ranked, with saving to a gig or set. */
export function MashupFinder({
  targets,
  savedIds,
  onSaved,
}: {
  targets: SaveTargets;
  /** Ideas that exist now (the page's list), so a removed idea can be saved again. */
  savedIds: ReadonlySet<string>;
  onSaved: (idea: MashupIdea) => void;
}) {
  const [want, setWant] = useState<Want>("vocals");
  const [picked, setPicked] = useState<Picked | null>(null);
  const [result, setResult] = useState<FindResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Bumped whenever the inputs change; a search only shows its answer if it's still the latest. */
  const search = useRef(0);

  const features = picked?.features;
  const ready = picked != null && features?.bpm != null && features.camelot != null;

  /** Drops the shown results and any search in flight. */
  function invalidate() {
    search.current++;
    setResult(null);
    setBusy(false);
    setError(null);
  }

  async function pick(track: TrackResult) {
    invalidate();
    setPicked({ track, features: null });
    const found = await fetchFeatures(track);
    setPicked((current) => (current?.track.id === track.id ? { track, features: found ?? { bpm: null, camelot: null, musical_key: null, genres: [] } } : current));
  }

  async function find() {
    if (!picked || !ready) return;
    const id = ++search.current;
    setBusy(true);
    setError(null);
    try {
      const found = await findMashups({
          want,
          seed: {
            spotify_id: picked.track.id,
            title: picked.track.name,
            artist: picked.track.artist,
            bpm: features.bpm!,
            camelot: features.camelot!.label,
            image: storableImage(picked.track.image),
            genres: features.genres.slice(0, 20),
          },
        });
      if (id === search.current) setResult(found);
    } catch (err) {
      if (id === search.current) setError(err instanceof Error ? err.message : "Couldn't search for mashups");
    } finally {
      if (id === search.current) setBusy(false);
    }
  }

  return (
    <>
      <section className={cn(PAGE_SECTION_CARD_CLASS, "relative z-20 flex flex-col gap-4 overflow-visible")} style={cohesiveCardStyle()} aria-labelledby="finder-title">
        <h2 id="finder-title" className={EYEBROW_CLASS}>
          Start from a track
        </h2>
        <div role="radiogroup" aria-label="What you need" className="grid gap-2 sm:grid-cols-2">
          {MODES.map(({ want: value, icon: Icon, title, detail }) => {
            const checked = want === value;
            return (
              <label
                key={value}
                className={cn(
                  "relative flex min-w-0 items-start gap-2.5 rounded-xl border px-3 py-2.5 transition-colors",
                  "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#a855f7]/50",
                  checked ? "border-[#a855f7]/60 bg-[#a855f7]/12" : "border-border bg-zinc-950/60 hover:border-[#a855f7]/35 hover:bg-[#a855f7]/5"
                )}
              >
                <input
                  type="radio"
                  name="mashup-want"
                  value={value}
                  checked={checked}
                  onChange={() => {
                    setWant(value);
                    invalidate();
                  }}
                  className="absolute inset-0 cursor-pointer appearance-none rounded-xl opacity-0"
                />
                <Icon className={cn("mt-0.5 size-4 flex-shrink-0", checked ? "text-[#c084fc]" : "text-muted-foreground")} />
                <span className="min-w-0">
                  <span className={cn("block truncate text-sm font-semibold", checked ? "text-[#c084fc]" : "text-foreground")}>{title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{detail}</span>
                </span>
              </label>
            );
          })}
        </div>
        <TrackSearch
          label={want === "vocals" ? "Your instrumental" : "Your vocal"}
          accentColor="purple"
          selectedTrack={picked?.track ?? null}
          onSelect={(track) => void pick(track)}
          onClear={() => {
            invalidate();
            setPicked(null);
          }}
          bpm={features?.bpm ?? null}
          musicalKey={features?.camelot?.label ?? null}
          audioAnalyzing={picked != null && features == null}
          enableFavoritesFilter
          compact
        />
        {picked && !features && (
          <p className="inline-flex items-center gap-2 text-xs text-muted-foreground" role="status">
            <Loader2 className="size-3.5 animate-spin" />
            Finding BPM and key…
          </p>
        )}
        {ready && (
          <p className="text-xs text-muted-foreground">
            {[`${features.bpm} BPM`, features.camelot!.label, ...features.genres.slice(0, 2)].join(" · ")}
          </p>
        )}
        {picked && features && !ready && <p className="text-sm text-amber-300">No BPM and key for this track yet, so there&rsquo;s nothing to match. Try another one.</p>}
        <button type="button" onClick={() => void find()} disabled={!ready || busy} className={cn(ACCENT_BUTTON_CLASS, "w-full sm:w-fit")}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
          {want === "vocals" ? "Find vocals" : "Find instrumentals"}
        </button>
        {error && <p className="text-sm text-red-400">{error}</p>}
      </section>

      {result && (
        <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-3")} style={cohesiveCardStyle()} aria-labelledby="matches-title">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2 id="matches-title" className="text-sm font-semibold tracking-wide text-foreground">
              {result.want === "vocals" ? "Vocals" : "Instrumentals"} for {result.seed.title}
            </h2>
            <p className="text-xs text-muted-foreground">
              {result.seed.bpm} BPM · {result.seed.camelot} · within 3 BPM, same key or one shift away
            </p>
          </div>
          {result.notes.map((note) => (
            <p key={note} className="text-sm text-muted-foreground">
              {note}
            </p>
          ))}
          {result.matches.length > 0 && (
            <ul className="flex flex-col gap-2" aria-labelledby="matches-title">
              {result.matches.map((match) => (
                <MashupMatchRow key={match.track.spotify_id ?? match.track.title} match={match} result={result} targets={targets} savedIds={savedIds} onSaved={onSaved} />
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  );
}
