"use client";

/**
 * The recs lab (`/recs-lab`, unlisted): pick a golden seed, see the engine's
 * What's Next picks for it, and rate each 👍 or 👎. "Score engine" runs every
 * rated seed and records the golden-set score (`lib/recs/lab/golden.ts`).
 * Talks to `/api/recs-lab`; outside mock mode it asks once for the lab key
 * (`RECS_LAB_TOKEN`) and keeps it in this browser.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Gauge, Loader2, Music, RotateCw, ThumbsDown, ThumbsUp } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import type { GoldenRating, GoldenScore, GoldenSeed } from "@/lib/recs/lab/golden";
import type { GoldenRun } from "@/lib/recs/lab/store";
import { trackKey } from "@/lib/recs/normalize";
import {
  ACCENT_BUTTON_CLASS,
  EYEBROW_CLASS,
  FIELD_CLASS,
  PAGE_SECTION_CARD_CLASS,
  SECONDARY_BUTTON_CLASS,
  cohesiveCardStyle,
} from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const KEY_STORAGE = "recs-lab-key";

interface Pick {
  spotify_id: string;
  name: string;
  artist: string;
  image: string | null;
  bpm: number;
  camelot: string;
  reason: string;
  source: string;
  score: number;
}

interface SeedRun {
  seed_id: string;
  resolved: { name: string; artist: string; bpm: number; camelot: string } | null;
  picks: Pick[];
  error?: string;
}

interface LabState {
  seeds: GoldenSeed[];
  ratings: GoldenRating[];
  runs: GoldenRun[];
  engine: string;
}

const GENRE_LABEL: Record<GoldenSeed["genre"], string> = {
  house: "House",
  "tech house": "Tech house",
  "uk garage": "UKG",
  "afro house": "Afro house",
};

class LabKeyError extends Error {}

/** One lab API call; a 401 throws `LabKeyError`. */
async function labFetch(key: string | null, method: "GET" | "POST", body?: unknown) {
  const res = await fetch("/api/recs-lab", {
    method,
    headers: { "Content-Type": "application/json", ...(key ? { "x-recs-lab-token": key } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (res.status === 401) throw new LabKeyError("Lab key needed.");
  // A timed-out function answers with an HTML page, not JSON.
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error ?? `The lab request failed (${res.status}).`);
  return data;
}

const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(2)}`;
const pct = (n: number) => `${Math.round(n * 100)}%`;

function RateButton({ active, kind, onClick, label }: { active: boolean; kind: "up" | "down"; onClick: () => void; label: string }) {
  const Icon = kind === "up" ? ThumbsUp : ThumbsDown;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={label}
      className={cn(
        "inline-flex size-9 items-center justify-center rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
        active
          ? kind === "up"
            ? "border-emerald-400/60 bg-emerald-400/15 text-emerald-300"
            : "border-rose-400/60 bg-rose-400/15 text-rose-300"
          : "border-border text-muted-foreground hover:border-[#a855f7]/40 hover:text-foreground"
      )}
    >
      <Icon className="size-4" aria-hidden="true" />
    </button>
  );
}

export function RecsLab() {
  const [key, setKey] = useState<string | null>(() =>
    typeof window === "undefined" ? null : window.localStorage.getItem(KEY_STORAGE)
  );
  const [needsKey, setNeedsKey] = useState(false);
  const [state, setState] = useState<LabState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  /** Engine runs by seed id, fetched once per seed. */
  const [runs, setRuns] = useState<Record<string, SeedRun>>({});
  /** Seeds whose engine run failed → why; "Try again" clears it, which runs the seed again. */
  const [runErrors, setRunErrors] = useState<Record<string, string>>({});
  const [scoring, setScoring] = useState(false);
  /** Picks (`seed_id::pick_key`) with a 👍/👎 write in flight → the newest write, and the rating the server has. */
  const ratingWrites = useRef(new Map<string, { latest: Promise<unknown>; saved: GoldenRating | null }>());

  const fail = useCallback((err: Error) => {
    if (err instanceof LabKeyError) setNeedsKey(true);
    else setError(err.message);
  }, []);
  const api = useCallback((method: "GET" | "POST", body?: unknown) => labFetch(key, method, body), [key]);

  useEffect(() => {
    let cancelled = false;
    labFetch(key, "GET")
      .then((data: LabState) => {
        if (cancelled) return;
        setState(data);
        setNeedsKey(false);
        setError(null);
      })
      .catch((err: Error) => !cancelled && fail(err));
    return () => {
      cancelled = true;
    };
  }, [key, fail]);

  const selected = chosen ?? state?.seeds[0]?.id ?? null;
  const run = selected ? runs[selected] : undefined;
  const runError = selected ? runErrors[selected] : undefined;
  const running = Boolean(state && selected && !run && !runError);

  useEffect(() => {
    if (!state || !selected || runs[selected] || runErrors[selected]) return;
    let cancelled = false;
    labFetch(key, "POST", { action: "run", seed_id: selected })
      .then((data: SeedRun) => !cancelled && setRuns((all) => ({ ...all, [selected]: data })))
      .catch((err: Error) => {
        if (cancelled) return;
        if (err instanceof LabKeyError) fail(err);
        else setRunErrors((all) => ({ ...all, [selected]: err.message }));
      });
    return () => {
      cancelled = true;
    };
  }, [state, selected, runs, runErrors, key, fail]);

  const ratingOf = (seedId: string, pick: Pick) =>
    state?.ratings.find((r) => r.seed_id === seedId && r.pick_key === trackKey(pick.name, pick.artist))?.rating ?? 0;

  async function rate(pick: Pick, value: 1 | -1) {
    if (!state || !selected) return;
    const seedId = selected;
    const next = ratingOf(seedId, pick) === value ? 0 : value;
    const pick_key = trackKey(pick.name, pick.artist);
    const shown = state.ratings.find((r) => r.seed_id === seedId && r.pick_key === pick_key) ?? null;
    /** This pick's rating set to `entry` (or cleared), leaving every other rating as it is now. */
    const withEntry = (entry: GoldenRating | null) =>
      setState((s) =>
        s && {
          ...s,
          ratings: [...s.ratings.filter((r) => !(r.seed_id === seedId && r.pick_key === pick_key)), ...(entry ? [entry] : [])],
        }
      );
    const entry = next === 0 ? null : { seed_id: seedId, pick_key, pick_spotify_id: pick.spotify_id, pick_name: pick.name, pick_artist: pick.artist, rating: next };
    const id = `${seedId}::${pick_key}`;
    // With no write in flight for this pick, what's shown is what the server has.
    const slot = ratingWrites.current.get(id) ?? { latest: Promise.resolve(), saved: shown };
    ratingWrites.current.set(id, slot);
    withEntry(entry);
    // One pick's writes go in click order, so a slow earlier one can't overwrite a later choice.
    const body = { action: "rate", seed_id: seedId, pick: { spotify_id: pick.spotify_id, name: pick.name, artist: pick.artist }, rating: next };
    const write = slot.latest.catch(() => undefined).then(() => api("POST", body));
    slot.latest = write;
    try {
      await write;
      slot.saved = entry;
    } catch (err) {
      // Only the newest choice matters. If it wasn't saved, show what the server has.
      if (slot.latest === write) {
        withEntry(slot.saved);
        fail(err as Error);
      }
    } finally {
      if (slot.latest === write) ratingWrites.current.delete(id);
    }
  }

  /** Run the selected seed again after its run failed. */
  function retryRun() {
    if (selected) setRunErrors(({ [selected]: _failed, ...rest }) => rest);
  }

  async function score() {
    setScoring(true);
    try {
      // The server reads the ratings first thing, so a 👍/👎 clicked just before must be saved by then.
      await Promise.allSettled([...ratingWrites.current.values()].map((w) => w.latest));
      const data = (await api("POST", { action: "score" })) as { score: GoldenScore; run: GoldenRun };
      setState((s) => (s ? { ...s, runs: [data.run, ...s.runs] } : s));
    } catch (err) {
      fail(err as Error);
    } finally {
      setScoring(false);
    }
  }

  if (needsKey) {
    return (
      <form
        className={cn(PAGE_SECTION_CARD_CLASS, "flex max-w-md flex-col gap-3")}
        style={cohesiveCardStyle()}
        onSubmit={(event) => {
          event.preventDefault();
          const value = new FormData(event.currentTarget).get("key")?.toString().trim() ?? "";
          window.localStorage.setItem(KEY_STORAGE, value);
          setKey(value);
        }}
      >
        <label htmlFor="lab-key" className="text-sm text-muted-foreground">
          This page is for tuning the recommendation engine. Enter the lab key (<code>RECS_LAB_TOKEN</code>).
        </label>
        <input id="lab-key" name="key" type="password" autoComplete="off" className={FIELD_CLASS} />
        <button type="submit" className={cn(ACCENT_BUTTON_CLASS, "w-fit")}>
          Open the lab
        </button>
      </form>
    );
  }

  const latest = state?.runs[0];
  const seed = state?.seeds.find((s) => s.id === selected);
  const ratedCount = (seedId: string) => state?.ratings.filter((r) => r.seed_id === seedId).length ?? 0;

  return (
    <>
      <PageHeader title="Recs lab" />
      <p className="max-w-prose text-sm text-muted-foreground">
        Rate the engine&apos;s What&apos;s Next picks for the golden set. Every engine change is scored against your 👍 and 👎.
      </p>
      {error && (
        <p role="alert" className="text-sm text-rose-300">
          {error}
        </p>
      )}

      <section aria-labelledby="score-title" className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-wrap items-center gap-x-8 gap-y-4")} style={cohesiveCardStyle()}>
        <div className="flex flex-col gap-1">
          <h2 id="score-title" className={EYEBROW_CLASS}>
            Golden-set score
          </h2>
          <p className="font-mono text-3xl font-semibold text-foreground">{latest ? signed(latest.score) : "—"}</p>
          <p className="text-xs text-muted-foreground">
            {latest
              ? `${pct(latest.liked)} 👍 · ${pct(latest.disliked)} 👎 · ${pct(latest.unrated)} unrated · ${latest.seeds} seeds · engine ${latest.engine}`
              : "Liked minus disliked in the top 3, averaged over rated seeds (−1 to +1). Not scored yet."}
          </p>
        </div>
        <button type="button" onClick={score} disabled={scoring || !state} className={ACCENT_BUTTON_CLASS}>
          {scoring ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Gauge className="size-4" aria-hidden="true" />}
          {scoring ? "Scoring…" : `Score engine ${state ? `(${state.engine})` : ""}`}
        </button>
        {state && state.runs.length > 1 && (
          <ol className="flex flex-col gap-0.5 text-xs text-muted-foreground" aria-label="Earlier scores">
            {state.runs.slice(1, 4).map((r) => (
              <li key={r.ran_at}>
                <span className="font-mono text-foreground">{signed(r.score)}</span> · {r.engine} · {new Date(r.ran_at).toLocaleDateString()}
              </li>
            ))}
          </ol>
        )}
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
        <section aria-labelledby="seeds-title" className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-3 p-4 md:p-4")} style={cohesiveCardStyle()}>
          <h2 id="seeds-title" className={EYEBROW_CLASS}>
            Seeds
          </h2>
          {!state ? (
            <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Loading seeds" />
          ) : (
            <ul className="-mx-1 flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
              {state.seeds.map((s) => (
                <li key={s.id} className="shrink-0 lg:shrink">
                  <button
                    type="button"
                    onClick={() => setChosen(s.id)}
                    aria-current={s.id === selected ? "true" : undefined}
                    className={cn(
                      "flex w-full min-w-44 flex-col items-start rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
                      s.id === selected ? "border-[#a855f7]/60 bg-[#a855f7]/10" : "border-transparent hover:border-border hover:bg-white/5"
                    )}
                  >
                    <span className="w-full truncate text-sm font-semibold text-foreground">{s.title}</span>
                    <span className="w-full truncate text-xs text-muted-foreground">{s.artist}</span>
                    <span className="mt-1 flex gap-2 text-[10px] text-muted-foreground">
                      <span>{GENRE_LABEL[s.genre]}</span>
                      <span>· {ratedCount(s.id)} rated</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="picks-title" className={cn(PAGE_SECTION_CARD_CLASS, "flex min-w-0 flex-col gap-3 p-4 md:p-5")} style={cohesiveCardStyle()}>
          <div className="flex flex-col gap-0.5">
            <h2 id="picks-title" className={EYEBROW_CLASS}>
              What&apos;s Next for
            </h2>
            <p className="truncate text-base font-semibold text-foreground">
              {seed ? `${seed.title} — ${seed.artist}` : "…"}
            </p>
            {run?.resolved && (
              <p className="font-mono text-[11px] text-muted-foreground">
                {run.resolved.bpm} BPM · {run.resolved.camelot}
                {seed?.paired_with ? ` · after “${seed.paired_with.title}”` : ""}
              </p>
            )}
          </div>
          {running ? (
            <div className="flex items-center gap-2 py-6 text-xs text-muted-foreground">
              <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden="true" />
              Running the engine…
            </div>
          ) : runError ? (
            <div className="flex flex-col items-start gap-3 py-4">
              <p role="alert" className="text-sm text-rose-300">
                Couldn&apos;t run the engine for this seed: {runError}
              </p>
              <button
                type="button"
                onClick={retryRun}
                className={cn(SECONDARY_BUTTON_CLASS, "text-xs")}
              >
                <RotateCw className="size-3.5" aria-hidden="true" />
                Try again
              </button>
            </div>
          ) : run?.error ? (
            <p className="py-4 text-sm text-muted-foreground">{run.error}</p>
          ) : run && run.picks.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">The engine has no picks for this seed.</p>
          ) : (
            <ol className="flex flex-col divide-y divide-border/40">
              {run?.picks.map((pick, i) => {
                const value = selected ? ratingOf(selected, pick) : 0;
                return (
                  <li key={pick.spotify_id} className="flex items-center gap-3 py-2.5">
                    <span className="w-4 shrink-0 text-right font-mono text-[11px] text-muted-foreground">{i + 1}</span>
                    <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted ring-1 ring-white/10">
                      {pick.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={pick.image} alt="" className="size-full object-cover" />
                      ) : (
                        <Music className="size-4 text-muted-foreground" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-foreground">{pick.name}</p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {pick.artist} · <span className="font-mono">{pick.bpm} BPM · {pick.camelot}</span> · score {pick.score.toFixed(2)}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground/80" title={pick.reason}>
                        {pick.reason}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      <RateButton kind="up" active={value === 1} onClick={() => void rate(pick, 1)} label={`Good pick: ${pick.name}`} />
                      <RateButton kind="down" active={value === -1} onClick={() => void rate(pick, -1)} label={`Bad pick: ${pick.name}`} />
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
          {run && run.picks.length > 0 && (
            <p className="text-[11px] text-muted-foreground/80">The picks What&apos;s Next shows for this seed. Score engine counts exactly these.</p>
          )}
        </section>
      </div>
    </>
  );
}
