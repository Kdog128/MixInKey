"use client";

import { forwardRef, useState } from "react";
import Link from "next/link";
import { CircleDashed, CircleMinus, ExternalLink, Star, type LucideIcon } from "lucide-react";
import type { MatchResponse } from "@/lib/festival/client";
import { TIER_COPY, TIERS, type ActMatch, type Confidence, type MatchBasis, type Reason, type Tier } from "@/lib/festival/match";
import { COHESIVE_INNER_CARD_CLASS, EYEBROW_CLASS, PAGE_SECTION_CARD_CLASS, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** Acts shown per tier before "Show all". */
const FIRST = 12;

const TIER_LOOK: Record<Tier, { icon: LucideIcon; text: string; hint: string }> = {
  must_see: { icon: Star, text: "text-[#c084fc]", hint: "Cross the field for these." },
  maybe: { icon: CircleDashed, text: "text-foreground/80", hint: "Worth a look if you’re nearby." },
  skip: { icon: CircleMinus, text: "text-sky-300", hint: "Outside your lanes." },
};

const CONFIDENCE: Record<Confidence, { label: string; className: string }> = {
  high: { label: "High confidence", className: "border-[#a855f7]/50 text-[#d8b4fe]" },
  medium: { label: "Medium confidence", className: "border-border text-foreground/80" },
  low: { label: "Low confidence", className: "border-border/70 text-muted-foreground" },
};

/** Lean-in / steer-away colours, as on the Taste page. */
const REASON_LOOK: Record<Reason["tone"], { mark: string; className: string }> = {
  plus: { mark: "+", className: "text-emerald-300" },
  minus: { mark: "−", className: "text-sky-300" },
  info: { mark: "·", className: "text-muted-foreground" },
};

/** "your quiz (4 of 10) · Spotify top artists … · 5 played sets …" — what the match could read. */
function basisLine(basis: MatchBasis, lastfm: MatchResponse["lastfm"]): string {
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  return [
    basis.quiz > 0 && `your quiz (${basis.quiz} of 10)`,
    ...basis.listening,
    basis.sets > 0 && plural(basis.sets, "played set"),
    basis.reactions > 0 && `🔥/🧊 on ${plural(basis.reactions, "artist")}`,
    basis.lists > 0 && `${plural(basis.lists, "track")} on your lists`,
    basis.favorites > 0 && plural(basis.favorites, "favorite"),
    lastfm.used && "Last.fm similar artists and tags",
  ]
    .filter(Boolean)
    .join(" · ");
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** The match: what it was, what it read, then must-see / maybe / skip side by side (stacked on a phone). */
export const MatchResults = forwardRef<HTMLHeadingElement, { result: MatchResponse }>(function MatchResults({ result }, headingRef) {
  const { festival, lineup, match, basis, lastfm } = result;
  const read = basisLine(basis, lastfm);
  const title = festival?.name ?? (festival ? hostOf(festival.url) : "Your lineup");
  const details = [festival?.dates, festival?.location].filter(Boolean).join(" · ");

  return (
    <section aria-labelledby="festival-results-title" className="flex flex-col gap-4" data-testid="festival-results">
      <div className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-3")} style={cohesiveCardStyle()}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="festival-results-title" ref={headingRef} tabIndex={-1} className="scroll-mt-12 text-lg font-semibold tracking-tight text-foreground focus:outline-none">
            {title}
          </h2>
          <p className="text-xs text-muted-foreground">
            {lineup.acts} {lineup.acts === 1 ? "act" : "acts"} · {TIERS.map((tier) => `${match[tier].length} ${TIER_COPY[tier].label.toLowerCase()}`).join(" · ")}
          </p>
        </div>
        {festival && (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            {details && <span>{details}</span>}
            <a href={festival.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-[#c084fc] hover:text-[#d8b4fe]">
              {hostOf(festival.url)}
              <ExternalLink className="size-3" aria-hidden="true" />
            </a>
            <span>{festival.cached ? "· From an earlier lookup of this page (no research spent)" : "· Researched just now with Perplexity"}</span>
          </p>
        )}
        {lineup.truncated > 0 && <p className="text-xs text-amber-200/80">Only the first {lineup.acts} acts were matched; {lineup.truncated} more were left out.</p>}
        <p className="text-xs leading-relaxed text-muted-foreground">
          <span className={cn(EYEBROW_CLASS, "mr-1.5")}>Matched against</span>
          {read || "nothing yet: no quiz, listening, sets, lists or favorites"}
        </p>
        {basis.thin && (
          <p className="rounded-xl border border-[#a855f7]/30 bg-[#a855f7]/10 px-3.5 py-2.5 text-sm text-foreground/85" data-testid="festival-thin-taste">
            Make the match sharper:{" "}
            <Link href="/taste" className="font-medium text-[#c084fc] hover:text-[#d8b4fe]">
              take the 10-question taste quiz
            </Link>{" "}
            or{" "}
            <Link href="/settings" className="font-medium text-[#c084fc] hover:text-[#d8b4fe]">
              connect Spotify or Last.fm
            </Link>
            , so artists can match on sound and listening, not only on your sets, lists and favorites.
          </p>
        )}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-3">
        {TIERS.map((tier) => (
          <TierColumn key={tier} tier={tier} acts={match[tier]} />
        ))}
      </div>
    </section>
  );
});

function TierColumn({ tier, acts }: { tier: Tier; acts: ActMatch[] }) {
  const [all, setAll] = useState(false);
  const look = TIER_LOOK[tier];
  const shown = all ? acts : acts.slice(0, FIRST);
  const id = `festival-tier-${tier}`;
  return (
    <section aria-labelledby={id} className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-3 p-4 md:p-5")} style={cohesiveCardStyle()} data-tier={tier}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 id={id} className={cn("flex items-center gap-2 text-sm font-semibold tracking-wide", look.text)}>
          <look.icon className="size-4 self-center" aria-hidden="true" />
          {TIER_COPY[tier].label}
          <span className="text-xs font-normal text-muted-foreground">{acts.length}</span>
        </h3>
        <p className="text-[11px] text-muted-foreground">{look.hint}</p>
      </div>
      {acts.length === 0 ? (
        <p className="text-xs leading-relaxed text-muted-foreground">{TIER_COPY[tier].empty}</p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label={TIER_COPY[tier].label}>
          {shown.map((act) => (
            <ActRow key={act.name} act={act} />
          ))}
        </ul>
      )}
      {acts.length > FIRST && (
        <button type="button" onClick={() => setAll((open) => !open)} className="self-start text-xs font-medium text-[#c084fc] hover:text-[#d8b4fe] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50">
          {all ? "Show fewer" : `Show all ${acts.length}`}
        </button>
      )}
    </section>
  );
}

function ActRow({ act }: { act: ActMatch }) {
  const confidence = CONFIDENCE[act.confidence];
  const where = [act.day, act.stage].filter(Boolean).join(" · ");
  return (
    <li className={cn(COHESIVE_INNER_CARD_CLASS, "flex flex-col gap-1.5 px-3 py-2.5")} style={cohesiveSurfaceStyle()} data-act={act.name}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium leading-snug text-foreground">{act.name}</p>
          {(where || act.genres.length > 0) && (
            <p className="truncate text-[11px] text-muted-foreground">{[where, act.genres.join(", ")].filter(Boolean).join(" · ")}</p>
          )}
        </div>
        <span
          className={cn("mt-0.5 flex-shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium whitespace-nowrap", confidence.className)}
          title={`Based on ${act.evidence} ${act.evidence === 1 ? "point" : "points"} of evidence`}
        >
          {confidence.label}
        </span>
      </div>
      <ul className="flex flex-col gap-0.5" aria-label={`Why: ${act.name}`}>
        {act.reasons.map((reason) => (
          <li key={reason.text} className="flex gap-1.5 text-xs leading-relaxed text-foreground/80">
            <span className={cn("w-2.5 flex-shrink-0 text-center font-mono", REASON_LOOK[reason.tone].className)} aria-hidden="true">
              {REASON_LOOK[reason.tone].mark}
            </span>
            <span className="min-w-0">{reason.text}</span>
          </li>
        ))}
      </ul>
    </li>
  );
}
