"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Globe, Loader2, Sparkles } from "lucide-react";
import { Chip } from "@/components/dig/chip";
import { ResearchPaused } from "@/components/dig/research-paused";
import { MatchResults } from "@/components/festival/match-results";
import { fetchFestivalSetup, FestivalRequestError, matchFestival, type FestivalSetup, type MatchInput, type MatchResponse } from "@/lib/festival/client";
import { MAX_LINEUP_CHARS, parseLineup } from "@/lib/festival/lineup";
import { MAX_URL_LENGTH } from "@/lib/festival/research";
import { ACCENT_BUTTON_CLASS, EYEBROW_CLASS, FIELD_CLASS, PAGE_SECTION_CARD_CLASS, SECONDARY_BUTTON_CLASS, cohesiveCardStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const PLACEHOLDER = "Paste the lineup: one act per line, or separated by commas. Days, stages, set times and b2bs are fine.";

type Pending = "paste" | "url" | null;

/**
 * Festival Match's form and results: paste a lineup (always works) or give
 * a festival page (researched through Perplexity, within the daily research
 * caps), then must-see / maybe / skip with reasons. The act count under the
 * paste box is the same parser the server runs.
 */
export function FestivalMatch() {
  const [setup, setSetup] = useState<FestivalSetup | null>(null);
  const [lineup, setLineup] = useState("");
  const [url, setUrl] = useState("");
  const [pending, setPending] = useState<Pending>(null);
  const [error, setError] = useState<{ source: Exclude<Pending, null>; message: string } | null>(null);
  const [result, setResult] = useState<MatchResponse | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    fetchFestivalSetup().then(setSetup, () => undefined);
  }, []);

  // Bring the results up (they open below the form) and move focus to them.
  useEffect(() => {
    if (!result || !heading.current) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    heading.current.scrollIntoView({ block: "start", behavior: smooth ? "smooth" : "auto" });
    heading.current.focus({ preventScroll: true });
  }, [result]);

  const found = useMemo(() => parseLineup(lineup), [lineup]);
  const research = setup?.research;

  async function run(source: Exclude<Pending, null>, input: MatchInput) {
    setPending(source);
    setError(null);
    try {
      setResult(await matchFestival(input));
    } catch (err) {
      const message = err instanceof Error ? err.message : "Festival Match hit an unexpected error. Try again.";
      setError({ source, message });
      if (err instanceof FestivalRequestError && err.paused && setup) setSetup({ ...setup, research: { paused: true, code: err.code, reason: message } });
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-6")} style={cohesiveCardStyle()}>
        <form
          aria-label="Paste a lineup"
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (found.acts.length > 0 && !pending) void run("paste", { lineup });
          }}
        >
          <label htmlFor="festival-lineup" className={EYEBROW_CLASS}>
            The lineup
          </label>
          <textarea
            id="festival-lineup"
            value={lineup}
            onChange={(e) => setLineup(e.target.value)}
            placeholder={PLACEHOLDER}
            maxLength={MAX_LINEUP_CHARS}
            rows={7}
            className={cn(FIELD_CLASS, "min-h-40 resize-y px-4 py-3 leading-relaxed")}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {setup && (
                <Chip pressed={lineup === setup.example} onClick={() => setLineup(setup.example)}>
                  Try an example
                </Chip>
              )}
              <span className="text-xs text-muted-foreground" aria-live="polite">
                {lineup.trim() ? `${found.acts.length} ${found.acts.length === 1 ? "act" : "acts"} found${found.truncated ? ` (${found.truncated} over the limit)` : ""}` : ""}
              </span>
            </div>
            <button type="submit" disabled={found.acts.length === 0 || pending != null} className={cn(ACCENT_BUTTON_CLASS, "px-4")}>
              {pending === "paste" ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
              {pending === "paste" ? "Matching…" : "Match the lineup"}
            </button>
          </div>
          {error?.source === "paste" && <p className="text-sm text-red-400">{error.message}</p>}
        </form>

        <form
          aria-label="Look up a festival page"
          className="flex flex-col gap-2 border-t border-border/60 pt-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (url.trim() && !pending) void run("url", { url });
          }}
        >
          <label htmlFor="festival-url" className={EYEBROW_CLASS}>
            Or a festival page
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="festival-url"
              type="url"
              inputMode="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              maxLength={MAX_URL_LENGTH}
              placeholder="https://festival.com/lineup"
              className={FIELD_CLASS}
            />
            <button type="submit" disabled={!url.trim() || pending != null || research?.paused} className={cn(SECONDARY_BUTTON_CLASS, "flex-shrink-0 whitespace-nowrap")}>
              {pending === "url" ? <Loader2 className="size-4 animate-spin" /> : <Globe className="size-4" />}
              {pending === "url" ? "Reading the page…" : "Look it up"}
            </button>
          </div>
          {research?.paused ? (
            <ResearchPaused status={research} />
          ) : (
            <p className="text-xs leading-relaxed text-muted-foreground">
              Perplexity reads the festival’s public pages (never anything behind a login). Each new page counts toward today’s research, like a dig.
            </p>
          )}
          {error?.source === "url" && !research?.paused && <p className="text-sm text-red-400">{error.message}</p>}
        </form>
      </div>

      {result && <MatchResults ref={heading} result={result} />}
    </div>
  );
}
