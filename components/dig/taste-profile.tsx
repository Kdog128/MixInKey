"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, RotateCcw, Shovel, Trash2 } from "lucide-react";
import { TasteQuiz } from "@/components/dig/taste-quiz";
import { PageHeader } from "@/components/page-header";
import { toast } from "@/components/ui/toast";
import { fetchTaste, removeListening, resetTaste, saveTaste, type TasteResponse } from "@/lib/dig/client";
import type { LearnedEntry, ListeningSource } from "@/lib/dig/taste";
import { EYEBROW_CLASS, PAGE_SECTION_CARD_CLASS, SECONDARY_BUTTON_CLASS, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const score = (n: number) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);

function SignalList({ title, tone, artists, styles }: { title: string; tone: "in" | "away"; artists: LearnedEntry[]; styles: LearnedEntry[] }) {
  const entries = [...artists.map((e) => ({ ...e, kind: "artist" })), ...styles.map((e) => ({ ...e, kind: "style" }))];
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h3 className={cn(EYEBROW_CLASS, tone === "in" ? "text-emerald-300" : "text-sky-300")}>{title}</h3>
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing yet.</p>
      ) : (
        <ul className="flex flex-col gap-1" aria-label={title}>
          {entries.map((entry) => (
            <li key={`${entry.kind}-${entry.name}`} className="flex items-baseline justify-between gap-3 text-sm">
              <span className={cn("truncate", entry.kind === "artist" ? "text-foreground" : "text-muted-foreground")}>{entry.name}</span>
              <span className={cn("flex-shrink-0 font-mono text-xs", tone === "in" ? "text-emerald-300" : "text-sky-300")}>{score(entry.score)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The played sets' feed (`lib/review/feed.ts`): what reviewed sets say, and the artist weights they add. */
function FromYourSets({ sets }: { sets: TasteResponse["view"]["sets"] }) {
  return (
    <div className="flex flex-col gap-2 border-t border-border/60 pt-3" role="group" aria-labelledby="from-sets-title">
      <h3 id="from-sets-title" className={EYEBROW_CLASS}>
        From your sets
      </h3>
      {sets ? (
        <>
          <p className="text-xs text-muted-foreground">
            From {sets.set_count} played sets. Updated each time you save a set review; Reset clears it too.
          </p>
          <ul className="flex flex-col gap-1 text-sm text-foreground/85" aria-label="What your sets say">
            {sets.lines.map((line) => (
              <li key={line}>· {line}</li>
            ))}
          </ul>
          {sets.artists.length > 0 && (
            <ul className="grid gap-x-5 gap-y-1 sm:grid-cols-2" aria-label="Artist weights from your sets">
              {sets.artists.map((entry) => (
                <li key={entry.name} className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="truncate text-foreground">{entry.name}</span>
                  <span className={cn("flex-shrink-0 font-mono text-xs", entry.score > 0 ? "text-emerald-300" : "text-sky-300")}>{score(entry.score)}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Nothing yet. Once two played sets are reviewed, what they say about your nights shows up here and goes into every brief.</p>
      )}
    </div>
  );
}

const synced = (iso: string) => (iso ? `Synced ${new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : "");

/** Listening history (`learned.listening`): each source's top artists and genres, with Remove; Settings connects them. */
function FromYourListening({ listening, onRemove, removing }: { listening: TasteResponse["view"]["listening"]; onRemove: (source: ListeningSource) => void; removing: ListeningSource | null }) {
  return (
    <div className="flex flex-col gap-3 border-t border-border/60 pt-3" role="group" aria-labelledby="from-listening-title">
      <h3 id="from-listening-title" className={EYEBROW_CLASS}>
        From your listening
      </h3>
      {listening.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing yet.{" "}
          <Link href="/settings" className="font-medium text-[#c084fc] hover:text-[#d8b4fe]">
            Connect Spotify or add your Last.fm username in Settings
          </Link>{" "}
          and your top artists lean every brief.
        </p>
      ) : (
        listening.map((entry) => (
          <div key={entry.source} className="flex flex-col gap-2" data-testid={`listening-${entry.source}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">{entry.label}</p>
                <p className="text-[11px] text-muted-foreground">{synced(entry.updated_at)}</p>
              </div>
              <button
                type="button"
                onClick={() => onRemove(entry.source)}
                disabled={removing != null}
                aria-label={`Remove ${entry.label}`}
                className={cn(SECONDARY_BUTTON_CLASS, "h-7 flex-shrink-0 px-2.5 text-xs")}
                style={cohesiveSurfaceStyle()}
              >
                {removing === entry.source ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                Remove
              </button>
            </div>
            <ul className="flex flex-wrap gap-1.5" aria-label={`Top artists, ${entry.label}`}>
              {entry.artists.map((artist, i) => (
                <li key={artist} className="rounded-full border border-border bg-zinc-950/60 px-2.5 py-0.5 text-xs text-foreground">
                  <span className="mr-1 font-mono text-[10px] text-muted-foreground">{i + 1}</span>
                  {artist}
                </li>
              ))}
            </ul>
            {entry.genres.length > 0 && (
              <ul className="grid gap-x-5 gap-y-1 sm:grid-cols-2" aria-label={`Genres, ${entry.label}`}>
                {entry.genres.map((genre) => (
                  <li key={genre.name} className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="truncate text-muted-foreground">{genre.name}</span>
                    <span className="flex-shrink-0 font-mono text-xs text-emerald-300">{score(genre.score)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))
      )}
    </div>
  );
}

function ProfileView({
  taste,
  onRetake,
  onReset,
  resetting,
  onRemoveListening,
  removing,
}: {
  taste: TasteResponse;
  onRetake: () => void;
  onReset: () => void;
  resetting: boolean;
  onRemoveListening: (source: ListeningSource) => void;
  removing: ListeningSource | null;
}) {
  const { view } = taste;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <section aria-labelledby="answers-title" className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-4")} style={cohesiveCardStyle()}>
        <div className="flex items-center justify-between gap-3">
          <h2 id="answers-title" className="text-sm font-semibold tracking-wide text-foreground">
            Quiz answers
          </h2>
          <button type="button" onClick={onRetake} className={cn(SECONDARY_BUTTON_CLASS, "px-3 py-1.5 text-xs")} style={cohesiveSurfaceStyle()}>
            <RotateCcw className="size-3.5" />
            Retake
          </button>
        </div>
        <dl className="flex flex-col divide-y divide-border/60">
          {taste.quiz.map((q) => {
            const answer = taste.answers[q.id];
            return (
              <div key={q.id} className="flex items-baseline justify-between gap-4 py-2 text-sm">
                <dt className="text-muted-foreground">{q.prompt}</dt>
                <dd className="text-right font-medium text-foreground">{answer ? q[answer].label : "—"}</dd>
              </div>
            );
          })}
        </dl>
      </section>

      <section aria-labelledby="learned-title" className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-4")} style={cohesiveCardStyle()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="learned-title" className="text-sm font-semibold tracking-wide text-foreground">
              Learned from reactions
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">🔥 / 🧊 reactions, your reviewed sets and your listening move these scores. They are injected into every brief.</p>
          </div>
          <button type="button" onClick={onReset} disabled={resetting} className={cn(SECONDARY_BUTTON_CLASS, "px-3 py-1.5 text-xs")} style={cohesiveSurfaceStyle()}>
            {resetting ? <Loader2 className="size-3.5 animate-spin" /> : <RotateCcw className="size-3.5" />}
            Reset
          </button>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <SignalList title="Leaning in" tone="in" {...view.leaningIn} />
          <SignalList title="Steering away" tone="away" {...view.steeringAway} />
        </div>
        {view.notes.length > 0 && (
          <ul className="flex flex-col gap-1 border-t border-border/60 pt-3 text-xs text-muted-foreground" aria-label="Recent reactions">
            {view.notes.map((note, i) => (
              <li key={`${note}-${i}`}>· {note}</li>
            ))}
          </ul>
        )}
        <FromYourSets sets={view.sets} />
        <FromYourListening listening={view.listening} onRemove={onRemoveListening} removing={removing} />
        <Link href="/gigs" className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-[#c084fc] hover:text-[#d8b4fe]">
          <Shovel className="size-3.5" />
          React to a pool to teach it more
        </Link>
      </section>
    </div>
  );
}

/**
 * `/taste`: the 10-question quiz until it's complete (or while retaking),
 * then "What MixInKey knows about you" — the answers, the learned 🔥/🧊
 * signals, what reviewed sets taught ("From your sets") and the top artists
 * and genres from Spotify / Last.fm ("From your listening", each removable),
 * with Retake and Reset.
 */
export function TasteProfile() {
  const [taste, setTaste] = useState<TasteResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retaking, setRetaking] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [removing, setRemoving] = useState<ListeningSource | null>(null);

  useEffect(() => {
    fetchTaste()
      .then(setTaste)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Couldn't load your taste profile"));
  }, []);

  const quizMode = taste != null && (!taste.complete || retaking);
  useEffect(() => {
    document.title = `${quizMode ? "Taste quiz" : "Taste"} | MixInKey`;
  }, [quizMode]);

  async function save(answers: TasteResponse["answers"]) {
    const next = await saveTaste(answers);
    setTaste(next);
    setRetaking(false);
    if (next.toast) toast(next.toast);
  }

  async function reset() {
    setResetting(true);
    try {
      const next = await resetTaste();
      setTaste(next);
      if (next.toast) toast(next.toast);
    } catch (err) {
      toast({ title: "Couldn't reset", description: err instanceof Error ? err.message : undefined, variant: "destructive" });
    } finally {
      setResetting(false);
    }
  }

  async function removeSource(source: ListeningSource) {
    setRemoving(source);
    try {
      const next = await removeListening(source);
      setTaste(next);
      if (next.toast) toast(next.toast);
    } catch (err) {
      toast({ title: "Couldn't remove it", description: err instanceof Error ? err.message : undefined, variant: "destructive" });
    } finally {
      setRemoving(null);
    }
  }

  return (
    <>
      <PageHeader
        icon="sliders-horizontal"
        title={quizMode ? "Taste quiz" : "What MixInKey knows about you"}
        description={quizMode ? "Ten calls that shape every dig's research and how the bench is ranked." : "Your quiz answers and what your reactions taught it. Every new dig is tuned to both."}
      />
      {error && (
        <p className={PAGE_SECTION_CARD_CLASS} style={cohesiveCardStyle()}>
          <span className="text-sm text-red-400">{error}</span>
        </p>
      )}
      {!taste && !error && (
        <div className="flex justify-center py-16">
          <Loader2 className="size-6 animate-spin text-muted-foreground" aria-label="Loading your taste profile" />
        </div>
      )}
      {taste &&
        (quizMode ? (
          <TasteQuiz quiz={taste.quiz} initial={taste.answers} onSave={save} onCancel={taste.complete ? () => setRetaking(false) : undefined} />
        ) : (
          <ProfileView
            taste={taste}
            onRetake={() => setRetaking(true)}
            onReset={() => void reset()}
            resetting={resetting}
            onRemoveListening={(source) => void removeSource(source)}
            removing={removing}
          />
        ))}
    </>
  );
}
