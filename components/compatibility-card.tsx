"use client";

/**
 * Compatibility results for two tracks, laid out as a dashboard (`app/page.tsx`).
 *
 * - A sticky header keeps both tracks in view (artwork, title, BPM, key, Add to Set)
 *   with the Expand all / Collapse all / Reset layout control.
 * - Verdict row: score ring, key relationship, mixing tip and score weighting, with
 *   Key Shift under them; the Camelot wheel beside them.
 * - Middle row: Track Comparison as a table (Factor | Track 1 | Track 2 | Match) next to
 *   What's Next or Bridge Tracks as a compact list.
 * - Footer: the Live APIs strip.
 *
 * Columns follow the card's own width (container queries), so a tablet gets two columns
 * where they fit. Below the `md` viewport the sections sit behind Overview | Details | Next
 * tabs. Every section collapses (`components/collapsible-section.tsx`) and the visitor's
 * choices persist (`lib/section-layout.ts`).
 *
 * What's Next and Bridge Tracks request `/api/recommendations/next-track` and `/bridge`;
 * that request logic belongs to the recommendation engine (`lib/recs/`).
 *
 * Key exports: `CompatibilityCard`, `TrackFeatures`, `AudioAnalysisSource`.
 */
import { useEffect, useId, useRef, useState } from "react";
import {
  CamelotKey,
  getBpmCompatibility,
  getDurationCompatibility,
  getGenreCompatibility,
  getKeyCompatibility,
  getKeyCompatStyle,
  getPopularityCompatibility,
  getReleaseDateCompatibility,
  getMixingTip,
  COMPATIBILITY_FACTOR_TOTAL,
  getStatBadgeStyle,
  parseMusicalKeyString,
  type KeyCompatibility,
  type KeyCompatStyle,
} from "@/lib/camelot";
import {
  computeOverallCompatibility,
  getCompatibilityScoreStyle,
  resolveCamelotKey,
} from "@/lib/compatibility-score";
import { keysClash } from "@/lib/key-shift";
import type { NextTrackSource } from "@/lib/recs/next-track";
import { useSectionLayout } from "@/lib/section-layout";
import { useMediaQuery } from "@/lib/use-media-query";
import { CamelotWheel } from "@/components/camelot-wheel";
import { TracklistImport } from "@/components/tracklist-import";
import { NextTrackEvidence } from "@/components/next-track-evidence";
import { Chip } from "@/components/dig/chip";
import { ReactionButtons } from "@/components/dig/reaction-buttons";
import { readSetFeedback, readSetFeedbackTimes, useSetFeedback, writeSetFeedback, type SetReaction } from "@/lib/set-feedback";
import type { LibraryFile } from "@/lib/library/scan";
import { lastLibrary } from "@/lib/library/store";
import { LIBRARY_POOL, liftOwned } from "@/lib/recs/library";
import {
  CollapsibleSection,
  SectionLayoutControl,
  SectionLayoutProvider,
} from "@/components/collapsible-section";
import { KeyShiftSection } from "@/components/key-shift";
import { LIVE_API_SOURCES, SourceBadgesFooter } from "@/components/source-badges-footer";
import { cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";
import { visitorFetch } from "@/lib/visitor-id";
import {
  Activity,
  ArrowRight,
  Calendar,
  Clock,
  Dices,
  Disc3,
  Gauge,
  GitBranch,
  Info,
  KeyRound,
  Lightbulb,
  ListPlus,
  Loader2,
  Music,
  Radio,
  SlidersHorizontal,
  Sparkles,
  Tag,
  TrendingUp,
  Zap,
} from "lucide-react";

import type { AudioAnalysisSource } from "@/lib/audio-analysis";

export type { AudioAnalysisSource };

export interface TrackFeatures {
  popularity: number;
  duration_ms: number;
  explicit: boolean;
  genres: string[];
  release_date: string | null;
  bpm: number | null;
  musical_key: string | null;
  camelot: CamelotKey | null;
  source: AudioAnalysisSource;
  needs_resolution?: boolean;
  needs_audio_analysis?: boolean;
}

interface CompatibilityCardProps {
  featuresA: TrackFeatures;
  featuresB: TrackFeatures;
  trackAId?: string;
  trackBId?: string;
  trackAName?: string;
  trackAArtist?: string;
  trackAImage?: string | null;
  trackBName?: string;
  trackBArtist?: string;
  trackBImage?: string | null;
  onAddToSetA?: () => void;
  onAddToSetB?: () => void;
  /** Result of the last Add to Set, shown under the buttons. */
  setlistMessage?: string | null;
}

interface BridgePathStep {
  spotify_id: string;
  name: string;
  artist: string;
  image: string | null;
  bpm: number;
  camelot: string;
  role: "start" | "bridge" | "end";
  fromPrevious: KeyCompatibility | null;
  /** Engine bridges only. */
  source?: NextTrackSource;
  sources?: NextTrackSource[];
  reason?: string;
  label?: string | null;
  links?: { tracklist?: string; beatport?: string };
}

interface BridgeTracksResponse {
  type: "path" | "partial";
  complete: boolean;
  bpmTolerancePercent: 6 | 8 | 10;
  intermediateCount: number;
  path: BridgePathStep[];
  message: string;
  /** Other single tracks that bridge the pair (engine bridges only). */
  alternatives?: BridgePathStep[];
}

const bridgeFetchInflight = new Map<string, Promise<BridgeTracksResponse>>();

interface NextTrackResult {
  /** Owned per the browser's library scan (`lib/recs/library.ts`). */
  in_library?: boolean;
  /** The list's wildcard (`lib/recs/variety.ts`). */
  wildcard?: boolean;
  /** Released in the last 7 days. */
  new_this_week?: boolean;
  spotify_id: string;
  name: string;
  artist: string;
  image: string | null;
  bpm: number | null;
  camelot: string;
  compatibility: KeyCompatibility;
  reason?: string;
  low_confidence?: boolean;
  /** Where it came from (badge) and its record label, source tracklist and Beatport page. */
  source?: NextTrackSource;
  /** Every source that found it, strongest first. */
  sources?: NextTrackSource[];
  label?: string | null;
  links?: { tracklist?: string; beatport?: string };
}

interface NextTrackResponse {
  tracks: NextTrackResult[];
  /** Why there are no tracks; absent on cached and older responses. */
  empty?: { code: string; message: string } | null;
  seed?: { low_confidence: boolean; originals: string[] };
  /** Things the DJ can do for better results, e.g. reconnect Spotify. */
  notes?: string[];
}

interface NextTrackRequest {
  /** Picks wanted (default 3); more when the card lifts owned tracks. */
  count?: number;
  track2: {
    spotify_id: string;
    camelot: string;
    bpm: number;
    name: string;
    artist: string;
    release_date: string | null;
  };
  exclude_spotify_ids?: string[];
  widen?: boolean;
  /** Track 1: never suggested, nor any song mashed into it. */
  paired_with?: { spotify_id: string; name?: string; artist?: string };
  /** The vibe: Same energy, Build or Cool down (`lib/recs/next-track.ts` `energyFit`). */
  energy?: Vibe;
}

type Vibe = "steady" | "up" | "down";
const VIBES: ReadonlyArray<{ id: Vibe; label: string }> = [
  { id: "steady", label: "Same energy" },
  { id: "up", label: "Build" },
  { id: "down", label: "Cool down" },
];

const nextTrackFetchInflight = new Map<string, Promise<NextTrackResponse>>();

function isNextTrackCompatType(type: KeyCompatibility["type"] | undefined): boolean {
  return (
    type === "compatible" ||
    type === "perfect" ||
    type === "relative" ||
    type === "energy_boost" ||
    type === "energy_drop"
  );
}

async function fetchNextTracksOnce(
  requestKey: string,
  body: NextTrackRequest,
  options?: { bust?: boolean }
): Promise<NextTrackResponse> {
  const bust = options?.bust ?? false;

  if (!bust) {
    const existing = nextTrackFetchInflight.get(requestKey);
    if (existing) return existing;
  }

  const promise = (async () => {
    const url = bust
      ? "/api/recommendations/next-track?bust=1"
      : "/api/recommendations/next-track";
    // The visitor id and the browser's 🔥/🧊 make picks personal (lib/recs/personal.ts).
    const res = await visitorFetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, reactions: readSetFeedback(), reacted_at: readSetFeedbackTimes() }),
    });

    if (!res.ok) throw new Error("Next track request failed");

    const data = (await res.json()) as NextTrackResponse;
    return { ...data, tracks: data.tracks ?? [] };
  })();

  if (bust) return promise;

  nextTrackFetchInflight.set(requestKey, promise);

  try {
    return await promise;
  } finally {
    nextTrackFetchInflight.delete(requestKey);
  }
}

async function fetchBridgeTracksOnce(
  requestKey: string,
  body: {
    track1: {
      spotify_id: string;
      camelot: string;
      bpm: number;
      name?: string;
      artist?: string;
      image?: string | null;
    };
    track2: {
      spotify_id: string;
      camelot: string;
      bpm: number;
      name?: string;
      artist?: string;
      image?: string | null;
    };
  },
  options?: { bust?: boolean }
): Promise<BridgeTracksResponse> {
  const bust = options?.bust ?? false;

  if (!bust) {
    const existing = bridgeFetchInflight.get(requestKey);
    if (existing) return existing;
  }

  const promise = (async (): Promise<BridgeTracksResponse> => {
    const url = bust
      ? "/api/recommendations/bridge?bust=1"
      : "/api/recommendations/bridge";
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok) throw new Error("Bridge request failed");

    const data = (await res.json()) as BridgeTracksResponse;
    return {
      type: data.type === "partial" ? "partial" : "path",
      complete: Boolean(data.complete),
      bpmTolerancePercent: data.bpmTolerancePercent === 8 || data.bpmTolerancePercent === 10
        ? data.bpmTolerancePercent
        : 6,
      intermediateCount: data.intermediateCount ?? Math.max(0, (data.path?.length ?? 0) - 2),
      path: data.path ?? [],
      message: data.message ?? "",
      alternatives: data.alternatives ?? [],
    };
  })();

  if (bust) return promise;

  bridgeFetchInflight.set(requestKey, promise);

  try {
    return await promise;
  } finally {
    bridgeFetchInflight.delete(requestKey);
  }
}

// ─── Shared bits ──────────────────────────────────────────────────────────────

const TRACK_ACCENTS = {
  1: {
    dot: "#a855f7",
    text: "text-[#c084fc]",
    button:
      "border-[#a855f7]/30 bg-[#a855f7]/10 text-[#c084fc] hover:border-[#a855f7]/50 hover:bg-[#a855f7]/20 hover:shadow-[0_0_16px_rgba(168,85,247,0.4)]",
  },
  2: {
    dot: "#3b82f6",
    text: "text-[#93c5fd]",
    button:
      "border-[#3b82f6]/30 bg-[#3b82f6]/10 text-[#93c5fd] hover:border-[#3b82f6]/50 hover:bg-[#3b82f6]/20 hover:shadow-[0_0_16px_rgba(59,130,246,0.4)]",
  },
} as const;

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50";

function pillStyle(style: KeyCompatStyle) {
  return { color: style.color, backgroundColor: style.bg, borderColor: style.border };
}

function Artwork({ src, className }: { src?: string | null; className?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className={cn("flex flex-shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted ring-1 ring-white/10", className)}>
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="size-full object-cover" onError={() => setFailed(true)} />
      ) : (
        <Music className="size-4 text-muted-foreground" aria-hidden />
      )}
    </div>
  );
}

/** Camelot key chip for a suggested track. */
function KeyChip({ camelot }: { camelot: string }) {
  if (!parseMusicalKeyString(camelot)) return null;
  return (
    <span
      className="inline-flex shrink-0 items-center rounded-md border px-1.5 py-px font-mono text-[10px] font-semibold"
      style={pillStyle(getKeyCompatStyle("compatible"))}
    >
      {camelot}
    </span>
  );
}

/** "Track 2: Relative Key". The prefix is read out but hidden on narrow lists. */
function CompatBadge({ compat, prefix }: { compat: KeyCompatibility; prefix: string }) {
  return (
    <span
      className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[10px] font-semibold leading-tight"
      style={pillStyle(getKeyCompatStyle(compat.type))}
    >
      <span className="@max-md:sr-only">{prefix}:&nbsp;</span>
      {compat.label}
    </span>
  );
}

function ListLoading({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-center gap-2 py-6 text-xs text-muted-foreground">
      <Loader2 className="size-4 animate-spin text-[#a855f7]" />
      {children}
    </div>
  );
}

// ─── Bridge Tracks ────────────────────────────────────────────────────────────

function pathStepLabel(step: BridgePathStep, index: number, path: BridgePathStep[]): string {
  if (step.role === "start") return "Track 1";
  if (step.role === "end") return "Track 2";
  const isLast = index === path.length - 1;
  if (isLast) return "Closest so far";
  const bridgeIndex = path.slice(1, index).filter((item) => item.role === "bridge").length;
  return `Bridge ${String.fromCharCode(65 + bridgeIndex)}`;
}

function BridgePathRow({ step, label }: { step: BridgePathStep; label: string }) {
  const labelColor =
    step.role === "start" ? "text-[#c084fc]" : step.role === "end" ? "text-[#93c5fd]" : "text-[#a855f7]";

  return (
    // The rule under each artwork joins the steps into one path.
    <li className="relative flex items-start gap-3 py-1 after:absolute after:-bottom-1 after:left-[15.5px] after:top-[40px] after:w-px after:bg-[#a855f7]/30 last:after:hidden">
      <Artwork src={step.image} className="size-8" />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <span className={cn("shrink-0 text-[10px] font-semibold uppercase tracking-wider", labelColor)}>
            {label}
          </span>
          <p className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{step.name}</p>
          {step.fromPrevious && <CompatBadge compat={step.fromPrevious} prefix="From previous" />}
        </div>
        <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
          {step.artist && <span className="min-w-0 truncate">{step.artist}</span>}
          <span className="shrink-0 font-mono text-[10px]">{step.bpm} BPM</span>
          <KeyChip camelot={step.camelot} />
          {step.label && <span className="min-w-0 truncate text-[10px] text-muted-foreground/80">{step.label}</span>}
        </div>
        <NextTrackEvidence reason={step.reason} source={step.source} sources={step.sources} links={step.links} />
      </div>
    </li>
  );
}

function BridgeTracksSection({
  trackAId,
  trackBId,
  trackAName,
  trackAArtist,
  trackAImage,
  trackBName,
  trackBArtist,
  trackBImage,
  camelotA,
  camelotB,
  bpmA,
  bpmB,
}: {
  trackAId: string;
  trackBId: string;
  trackAName?: string;
  trackAArtist?: string;
  trackAImage?: string | null;
  trackBName?: string;
  trackBArtist?: string;
  trackBImage?: string | null;
  camelotA: CamelotKey;
  camelotB: CamelotKey;
  bpmA: number | null;
  bpmB: number | null;
}) {
  const [loading, setLoading] = useState(true);
  const [bridgeResponse, setBridgeResponse] = useState<BridgeTracksResponse | null>(null);

  const requestKey = `${trackAId}:${trackBId}:${camelotA.label}:${camelotB.label}:${bpmA ?? 0}:${bpmB ?? 0}`;
  const requestBody = {
    track1: {
      spotify_id: trackAId,
      camelot: camelotA.label,
      bpm: bpmA ?? 0,
      name: trackAName,
      artist: trackAArtist,
      image: trackAImage,
    },
    track2: {
      spotify_id: trackBId,
      camelot: camelotB.label,
      bpm: bpmB ?? 0,
      name: trackBName,
      artist: trackBArtist,
      image: trackBImage,
    },
  };

  useEffect(() => {
    let cancelled = false;

    async function loadInitialBridges() {
      setLoading(true);
      try {
        const results = await fetchBridgeTracksOnce(requestKey, requestBody);
        if (cancelled) return;
        setBridgeResponse(results);
      } catch {
        if (!cancelled) setBridgeResponse(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadInitialBridges();
    return () => {
      cancelled = true;
    };
  }, [trackAId, trackBId, camelotA.label, camelotB.label, bpmA, bpmB]);

  const path = bridgeResponse?.path ?? [];
  const alternatives = (bridgeResponse?.alternatives ?? []).filter((step) => step.fromPrevious);
  const looserMatch = (bridgeResponse?.bpmTolerancePercent ?? 6) > 6;
  return (
    <CollapsibleSection
      id="next"
      title="Bridge Tracks"
      icon={GitBranch}
      summary={
        loading
          ? "Finding bridge tracks…"
          : path.length === 0
            ? "No mixable path found"
            : `${bridgeResponse!.intermediateCount} bridge track${bridgeResponse!.intermediateCount === 1 ? "" : "s"} · ${bridgeResponse!.bpmTolerancePercent}% BPM window${bridgeResponse!.complete ? "" : " · partial path"}`
      }
      warning={!loading && bridgeResponse && (looserMatch || !bridgeResponse.complete) ? "#fbbf24" : null}
      bodyClassName="flex flex-col gap-2"
    >
      <p className="text-[11px] leading-snug text-muted-foreground/80">
        {loading
          ? "Looking for tracks that connect both keys…"
          : bridgeResponse?.message || "Play through this sequence to connect both tracks"}
        {!loading && bridgeResponse && (
          <span className="font-medium" style={{ color: looserMatch ? "#fbbf24" : "#c084fc" }}>
            {" · "}
            {looserMatch
              ? `Looser match — ${bridgeResponse.bpmTolerancePercent}% BPM window`
              : `${bridgeResponse.bpmTolerancePercent}% BPM window`}
            {bridgeResponse.complete ? "" : " · partial path"}
          </span>
        )}
      </p>

      {loading ? (
        <ListLoading>Finding bridge tracks…</ListLoading>
      ) : path.length === 0 ? (
        <p className="py-4 text-center text-xs text-muted-foreground/70">
          Couldn’t find a mixable path toward Track 2 in the cache.
        </p>
      ) : (
        <ol className="@container flex flex-col">
          {path.map((step, index) => (
            <BridgePathRow
              key={`${step.spotify_id}-${index}`}
              step={step}
              label={pathStepLabel(step, index, path)}
            />
          ))}
        </ol>
      )}
      {!loading && alternatives.length > 0 && (
        <div className="flex flex-col">
          <p className="pt-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Or bridge with</p>
          <ul className="@container flex flex-col divide-y divide-border/40">
            {alternatives.map((step) => (
              <NextTrackRow key={step.spotify_id} from="Track 1" track={{ ...step, compatibility: step.fromPrevious! }} />
            ))}
          </ul>
        </div>
      )}
    </CollapsibleSection>
  );
}

/** What's Next shows this many picks. */
const NEXT_TRACK_COUNT = 3;
let libraryFiles: Promise<LibraryFile[] | null> | null = null;
/** The files of the library scan cached in this browser (Prep's library check), read once per page. */
const localLibraryFiles = () => (libraryFiles ??= lastLibrary().then((l) => l?.files ?? null, () => null));

/** What's Next as this DJ sees it: with a library scan in the browser, a few more picks and the owned ones lifted. */
async function fetchNextTracksForDj(requestKey: string, body: NextTrackRequest, options?: { bust?: boolean }): Promise<NextTrackResponse> {
  const files = await localLibraryFiles();
  if (!files?.length) return fetchNextTracksOnce(requestKey, body, options);
  const result = await fetchNextTracksOnce(`${requestKey}:library`, { ...body, count: LIBRARY_POOL }, options);
  return { ...result, tracks: liftOwned(result.tracks, files, NEXT_TRACK_COUNT) };
}

// ─── What's Next ──────────────────────────────────────────────────────────────

const REC_REACTIONS = ["fire", "ice"] as const;
const REC_REACTION_HINTS = { fire: "More like this", ice: "Less like this; it won't be suggested again" };

function NextTrackRow({
  track,
  from = "Track 2",
  feedback,
}: {
  track: NextTrackResult;
  from?: string;
  /** 🔥/🧊 on the pick (What's Next). */
  feedback?: { reaction: SetReaction | null; busy: boolean; onReact: (reaction: SetReaction | null) => void };
}) {
  return (
    <li className="flex flex-wrap items-start gap-x-3 py-2">
      <Artwork src={track.image} className="size-10" />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{track.name}</p>
          <CompatBadge compat={track.compatibility} prefix={from} />
        </div>
        <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
          <span className="min-w-0 truncate">{track.artist}</span>
          {track.bpm != null && (
            <span
              className="shrink-0 font-mono text-[10px]"
              title={track.low_confidence ? "From a DJ-mix edit — BPM and key may be pitched" : undefined}
            >
              {track.low_confidence ? "≈" : ""}
              {track.bpm} BPM
            </span>
          )}
          <KeyChip camelot={track.camelot} />
          {track.label && <span className="min-w-0 truncate text-[10px] text-muted-foreground/80">{track.label}</span>}
        </div>
        <NextTrackEvidence
          reason={track.reason}
          source={track.source}
          sources={track.sources}
          links={track.links}
          inLibrary={track.in_library}
          wildcard={track.wildcard}
          newThisWeek={track.new_this_week}
        />
      </div>
      {feedback && (
        <>
          {/* Narrow lists (phones): 🔥/🧊 get a second line under the text, so the title keeps the first, as in the Set Planner. */}
          <span aria-hidden="true" className="order-last basis-full @md:hidden" />
          <ReactionButtons
            track={{ title: track.name, reaction: feedback.reaction }}
            busy={feedback.busy}
            onReact={(reaction) => feedback.onReact(reaction === "fire" || reaction === "ice" ? reaction : null)}
            reactions={REC_REACTIONS}
            hints={REC_REACTION_HINTS}
            className="order-last -mb-1 -ml-1 pl-[52px] @md:order-none @md:-mr-1 @md:mb-0 @md:ml-0 @md:pl-0"
          />
        </>
      )}
    </li>
  );
}

interface AiPicksResponse {
  status: "ok" | "paused" | "timeout" | "error";
  picks: NextTrackResult[];
  message?: string;
  cached?: boolean;
}

const QUIET_ACTION_CLASS = cn(
  "inline-flex w-fit items-center gap-1.5 rounded-sm text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-50",
  FOCUS_RING
);

async function fetchAiPicks(body: string, cachedOnly: boolean): Promise<AiPicksResponse | null> {
  try {
    const res = await visitorFetch("/api/recommendations/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: cachedOnly ? JSON.stringify({ ...JSON.parse(body), cached_only: true }) : body,
    });
    if (!res.ok) return { status: "error", picks: [], message: "AI picks failed. Try again later." };
    return (await res.json()) as AiPicksResponse;
  } catch {
    return null;
  }
}

/**
 * "Ask AI for picks": the Claude agent's tool-verified picks for Track 2, on
 * request (each run counts against a daily cap). Cached picks for the same
 * seed show without asking. Keyed by the pair, so a new pair starts fresh.
 */
function AiPicks({
  seed,
  pairedWith,
  hiddenIds,
}: {
  seed: { spotify_id: string; name: string; artist: string; camelot: string; bpm: number };
  pairedWith?: NextTrackRequest["paired_with"];
  /** Tracks not to list again: those What's Next shows, and the ones the DJ 🧊'd. */
  hiddenIds: Set<string>;
}) {
  const [state, setState] = useState<{ loading: boolean; result: AiPicksResponse | null }>({ loading: false, result: null });
  const body = JSON.stringify({ seeds: [seed], paired_with: pairedWith ?? null, count: 3 });

  useEffect(() => {
    let cancelled = false;
    void fetchAiPicks(body, true).then((data) => {
      if (!cancelled && data && data.picks.length > 0) setState({ loading: false, result: data });
    });
    return () => {
      cancelled = true;
    };
  }, [body]);

  async function ask() {
    // The last answer's picks are all in What's Next already (it blends cached AI picks): ask past them,
    // or the cache gives the same answer again. A first ask stays unfiltered, so the cache can serve it later.
    const exclude = state.result?.picks.length ? [...hiddenIds].slice(0, 50) : [];
    setState({ loading: true, result: null });
    const data = await fetchAiPicks(exclude.length > 0 ? JSON.stringify({ ...JSON.parse(body), exclude }) : body, false);
    setState({ loading: false, result: data ?? { status: "error", picks: [], message: "Couldn’t reach MixInKey. Try again." } });
  }

  const picks = state.result?.picks.filter((p) => !hiddenIds.has(p.spotify_id)) ?? [];
  if (state.loading) return <ListLoading>Claude is finding and checking picks…</ListLoading>;
  if (picks.length > 0) {
    return (
      <div className="flex flex-col">
        <p className="flex items-center gap-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          <Sparkles className="size-3.5 text-[#a855f7]" aria-hidden="true" />
          AI picks
        </p>
        <ul className="@container flex flex-col divide-y divide-border/40">
          {picks.map((track) => (
            <NextTrackRow key={track.spotify_id} track={track} />
          ))}
        </ul>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <button type="button" onClick={() => void ask()} className={QUIET_ACTION_CLASS}>
        <Sparkles className="size-3.5" aria-hidden="true" />
        Ask AI for picks
      </button>
      {state.result && (
        <p
          role="status"
          className={cn("text-[11px] leading-snug", state.result.status === "paused" ? "text-[#fbbf24]" : "text-muted-foreground")}
        >
          {state.result.message ?? "The AI found nothing new that passed MixInKey’s checks."}
        </p>
      )}
    </div>
  );
}

function NextTrackSection({
  trackBId,
  trackBName,
  trackBArtist,
  trackBReleaseDate,
  camelotB,
  bpmB,
  pairedWith,
}: {
  trackBId: string;
  trackBName?: string;
  trackBArtist?: string;
  trackBReleaseDate: string | null;
  camelotB: CamelotKey;
  bpmB: number | null;
  /** Track 1 of the comparison: never suggested, nor any song mashed into it. */
  pairedWith?: { spotify_id: string; name?: string; artist?: string };
}) {
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState<NextTrackResponse | null>(null);
  /** Every track shown for this seed, so re-rolls bring new ones. */
  const seenRef = useRef(new Set<string>());
  const reactions = useSetFeedback();
  const [reactingId, setReactingId] = useState<string | null>(null);
  const [vibe, setVibe] = useState<Vibe | null>(null);

  const requestKey = `${trackBId}:${camelotB.label}:${bpmB ?? 0}:${trackBName ?? ""}:${trackBArtist ?? ""}:${pairedWith?.spotify_id ?? ""}:${vibe ?? ""}`;
  const requestBody: NextTrackRequest = {
    track2: {
      spotify_id: trackBId,
      camelot: camelotB.label,
      bpm: bpmB ?? 0,
      name: trackBName ?? "",
      artist: trackBArtist ?? "",
      release_date: trackBReleaseDate,
    },
    ...(pairedWith ? { paired_with: pairedWith } : {}),
    ...(vibe ? { energy: vibe } : {}),
  };

  function show(next: NextTrackResponse | null) {
    setResult(next);
    for (const track of next?.tracks ?? []) seenRef.current.add(track.spotify_id);
  }

  async function reload() {
    setLoading(true);
    try {
      show(await fetchNextTracksForDj(requestKey, requestBody, { bust: true }));
    } catch {
      show(null);
    } finally {
      setLoading(false);
    }
  }

  /** 🔥/🧊 a pick: saved in this browser (shared with the Set Planner) and to the visitor's taste, then re-ranked in place. */
  async function react(track: NextTrackResult, reaction: SetReaction | null) {
    setReactingId(track.spotify_id);
    writeSetFeedback(track.spotify_id, reaction);
    if (reaction === "ice") setResult((r) => r && { ...r, tracks: r.tracks.filter((t) => t.spotify_id !== track.spotify_id) });
    try {
      await visitorFetch("/api/recommendations/react", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ track: { spotify_id: track.spotify_id, name: track.name, artist: track.artist }, reaction }),
      }).catch(() => null);
      show(await fetchNextTracksForDj(requestKey, requestBody, { bust: true }));
    } catch {
      // Keep the current list; the reaction is saved in this browser either way.
    } finally {
      setReactingId(null);
    }
  }

  async function handleReroll() {
    setLoading(true);
    try {
      const exclude = [...seenRef.current];
      let next = await fetchNextTracksForDj(
        requestKey,
        { ...requestBody, widen: true, exclude_spotify_ids: exclude },
        { bust: true }
      );
      if (next.tracks.length === 0 && exclude.length > 0) {
        // Every verified pick has been shown: start the cycle again.
        seenRef.current.clear();
        next = await fetchNextTracksForDj(requestKey, { ...requestBody, widen: true }, { bust: true });
      }
      show(next);
    } catch {
      show(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    seenRef.current = new Set();

    async function loadInitialNextTracks() {
      setLoading(true);
      try {
        const results = await fetchNextTracksForDj(requestKey, requestBody);
        if (cancelled) return;
        show(results);
      } catch {
        if (!cancelled) show(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadInitialNextTracks();
    return () => {
      cancelled = true;
    };
  }, [trackBId, camelotB.label, bpmB, trackBName, trackBArtist, pairedWith?.spotify_id, vibe]);

  const tracks = result?.tracks ?? [];
  const emptyMessage = result
    ? result.empty?.message ?? "No compatible tracks found yet."
    : "Couldn’t load suggestions. Check your connection and try again.";
  const segmentOriginals = result?.seed?.originals ?? [];
  const rerollButton = (
    <span className="group/next-reroll relative inline-flex">
      <button
        type="button"
        onClick={handleReroll}
        disabled={loading}
        aria-label="Get different suggestions"
        className={cn(
          "inline-flex rounded-md p-1.5 text-muted-foreground transition-[color,filter] hover:text-white hover:drop-shadow-[0_0_8px_rgba(168,85,247,0.85)] disabled:pointer-events-none disabled:opacity-40 disabled:grayscale",
          FOCUS_RING
        )}
      >
        <Dices className="size-5" aria-hidden="true" />
      </button>
      <span
        role="tooltip"
        className="pointer-events-none invisible absolute right-0 top-[calc(100%+6px)] z-50 w-max rounded-md border border-border bg-popover px-2.5 py-1.5 text-[11px] text-popover-foreground opacity-0 shadow-lg transition-opacity duration-150 group-hover/next-reroll:visible group-hover/next-reroll:opacity-100"
      >
        Get different suggestions
      </span>
    </span>
  );

  return (
    <CollapsibleSection
      id="next"
      title="What's Next"
      icon={Sparkles}
      summary={
        loading
          ? "Finding next tracks…"
          : tracks.length > 0
            ? `${tracks.length} track${tracks.length === 1 ? "" : "s"} that flow after Track 2`
            : emptyMessage
      }
      warning={!loading && result?.seed?.low_confidence ? "#fbbf24" : null}
      actions={rerollButton}
      bodyClassName="flex flex-col gap-1"
    >
      <p className="text-[11px] leading-snug text-muted-foreground/80">Tracks that flow well after Track 2</p>
      <div role="group" aria-label="Vibe" className="flex flex-wrap gap-1.5 pt-1">
        {VIBES.map(({ id, label }) => (
          <Chip key={id} pressed={vibe === id} onClick={() => setVibe(vibe === id ? null : id)} className="min-h-7 px-2.5 text-[11px]">
            {label}
          </Chip>
        ))}
      </div>
      {!loading && result?.seed?.low_confidence && (
        <p className="text-[11px] font-medium leading-snug text-[#fbbf24]">
          DJ-mix segment — matched on{" "}
          {segmentOriginals.length > 0 ? segmentOriginals.join(" + ") : "the original songs"}. BPM and
          key may be pitched.
        </p>
      )}

      {loading ? (
        <ListLoading>Finding next tracks…</ListLoading>
      ) : tracks.length === 0 ? (
        <div className="flex flex-col items-center gap-3 px-2 py-4 text-center">
          <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">{emptyMessage}</p>
          <button
            type="button"
            onClick={handleReroll}
            className={cn(
              "inline-flex items-center justify-center gap-2 rounded-lg border border-[#a855f7]/30 bg-[#a855f7]/10 px-3 py-2 text-xs font-semibold text-[#c084fc] transition-[colors,box-shadow,border-color] hover:border-[#a855f7]/50 hover:bg-[#a855f7]/20 hover:shadow-[0_0_16px_rgba(168,85,247,0.4)]",
              FOCUS_RING
            )}
          >
            <Dices className="size-3.5" aria-hidden="true" />
            {result ? "Try other sources" : "Try again"}
          </button>
        </div>
      ) : (
        <ul className="@container flex flex-col divide-y divide-border/40">
          {tracks.map((track) => (
            <NextTrackRow
              key={track.spotify_id}
              track={track}
              feedback={{
                reaction: reactions[track.spotify_id] ?? null,
                busy: reactingId !== null,
                onReact: (reaction) => void react(track, reaction),
              }}
            />
          ))}
        </ul>
      )}
      {bpmB != null && trackBName && trackBArtist && (
        <AiPicks
          key={`${trackBId}:${pairedWith?.spotify_id ?? ""}`}
          seed={{ spotify_id: trackBId, name: trackBName, artist: trackBArtist, camelot: camelotB.label, bpm: bpmB }}
          pairedWith={pairedWith}
          hiddenIds={
            new Set([...tracks.map((t) => t.spotify_id), ...Object.keys(reactions).filter((id) => reactions[id] === "ice")])
          }
        />
      )}
      <TracklistImport onAdded={() => void reload()} />
      {!loading &&
        result?.notes?.map((note) => (
          <p key={note} className="text-[11px] leading-snug text-muted-foreground/70">
            {note}
          </p>
        ))}
    </CollapsibleSection>
  );
}

// ─── Verdict ──────────────────────────────────────────────────────────────────

function getDefaultBadgeLabel(score: number): string {
  if (score >= 70) return "Compatible";
  if (score >= 50) return "Moderate";
  return "Divergent";
}

function ScoreRing({ score, size }: { score: number; size: number }) {
  const glowFilterId = useId();
  const strokeWidth = size * 0.0625;
  const ringPadding = size * 0.125;
  const r = (size - ringPadding) / 2;
  const circ = 2 * Math.PI * r;
  const progress = (score / 100) * circ;
  const { color } = getCompatibilityScoreStyle(score);
  const cx = size / 2;
  const cy = size / 2;
  const glowPad = size * 0.0875;
  const blurStdDev = size * 0.022;

  return (
    <div className="relative flex-shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} overflow="visible" aria-hidden="true">
        <defs>
          <filter
            id={glowFilterId}
            filterUnits="userSpaceOnUse"
            x={cx - r - glowPad}
            y={cy - r - glowPad}
            width={(r + glowPad) * 2}
            height={(r + glowPad) * 2}
          >
            <feGaussianBlur in="SourceGraphic" stdDeviation={blurStdDev} result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <g transform={`rotate(-90 ${cx} ${cy})`}>
          <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={strokeWidth} />
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke={color}
            strokeWidth={strokeWidth}
            strokeDasharray={`${progress} ${circ}`}
            strokeLinecap="round"
            filter={`url(#${glowFilterId})`}
            style={{ transition: "stroke-dasharray 1s ease" }}
          />
        </g>
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-bold tabular-nums leading-none" style={{ color, fontSize: size * 0.27 }}>
          {score}
        </span>
        <span className="text-muted-foreground" style={{ fontSize: size * 0.1, marginTop: size * 0.03 }}>
          / 100
        </span>
      </div>
    </div>
  );
}

function InsufficientScorePlaceholder({ size }: { size: number }) {
  return (
    <div
      className="flex flex-shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.03] px-3 text-center"
      style={{ width: size, height: size }}
    >
      <p className="text-[10px] leading-snug text-muted-foreground">Insufficient data for compatibility scoring</p>
    </div>
  );
}

// ─── Track Comparison ─────────────────────────────────────────────────────────

interface FactorRow {
  label: string;
  /** Name in a collapsed summary, e.g. "Release" for "Release Date". */
  short?: string;
  icon: React.ElementType;
  valueA: React.ReactNode;
  valueB: React.ReactNode;
  /** 0–100; rows without a score (Artist genres) get no badge. */
  score?: number;
  badgeText?: string;
  badgeStyle?: KeyCompatStyle;
  /** Values are word lists (Artist Genres): sans instead of mono. */
  sans?: boolean;
}

/** The rows whose data exists (`false` marks a missing one). */
function presentRows(rows: (FactorRow | false)[]): FactorRow[] {
  return rows.filter((row): row is FactorRow => row !== false);
}

function factorBadge(row: FactorRow): { label: string; style: KeyCompatStyle } | null {
  if (row.score == null) return null;
  return {
    label: row.badgeText ?? getDefaultBadgeLabel(row.score),
    style: row.badgeStyle ?? getStatBadgeStyle(row.score),
  };
}

/** "Duration divergent · Release, popularity compatible": weakest first, equal verdicts grouped. */
function summarizeFactors(rows: FactorRow[]): string {
  const groups = new Map<string, string[]>();
  for (const row of [...rows].sort((a, b) => a.score! - b.score!)) {
    const verdict = factorBadge(row)!.label.toLowerCase();
    groups.set(verdict, [...(groups.get(verdict) ?? []), row.short ?? row.label]);
  }
  return [...groups]
    .map(([verdict, names]) => `${sentenceCase(names.join(", ").toLowerCase())} ${verdict}`)
    .join(" · ");
}

/** Color of the weakest factor scoring under 70, for a collapsed section's warning dot. */
function factorWarning(rows: FactorRow[]): string | null {
  const weakest = rows
    .filter((row) => row.score != null && row.score < 70)
    .sort((a, b) => a.score! - b.score!)[0];
  return weakest ? factorBadge(weakest)!.style.color : null;
}

function CompatibilityMeter({ score, color }: { score: number; color: string }) {
  return (
    <div
      className="relative mt-1 h-1 w-full max-w-[6.5rem] cursor-help overflow-hidden rounded-full bg-white/5"
      title={`Match ${score}/100. Bar length reflects compatibility score, not the raw distance between values.`}
    >
      <div
        className="absolute inset-y-0 left-0 rounded-full"
        style={{ width: `${score}%`, background: color, boxShadow: `0 0 4px ${color}`, transition: "width 0.8s ease" }}
      />
    </div>
  );
}

function FactorBadge({ row }: { row: FactorRow }) {
  const badge = factorBadge(row);
  if (!badge) return null;
  return (
    <>
      <span
        className="inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium leading-tight"
        style={pillStyle(badge.style)}
      >
        {badge.label}
      </span>
      <CompatibilityMeter score={row.score!} color={badge.style.color} />
    </>
  );
}

/**
 * Factor | Track 1 | Track 2 | Match. Below the `@md` container width the Match
 * column folds under the factor name. Every table shares the column widths, so
 * the groups under More factors and Genres line up with the rows above them.
 */
function ComparisonTable({ rows, caption, showHeader = false }: { rows: FactorRow[]; caption: string; showHeader?: boolean }) {
  return (
    <table className="w-full table-fixed border-collapse text-xs">
      <caption className="sr-only">{caption}</caption>
      <colgroup>
        <col className="w-[6.5rem] @md:w-[8.25rem]" />
        <col />
        <col />
        <col className="hidden w-[7.5rem] @md:table-column" />
      </colgroup>
      <thead className={cn(!showHeader && "sr-only")}>
        <tr className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
          <th scope="col" className="pb-1.5 text-left font-semibold">Factor</th>
          {([1, 2] as const).map((slot) => (
            <th key={slot} scope="col" className={cn("pb-1.5 pr-2 text-left font-semibold", TRACK_ACCENTS[slot].text)}>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-1.5 rounded-full" style={{ background: TRACK_ACCENTS[slot].dot }} aria-hidden />
                Track {slot}
              </span>
            </th>
          ))}
          <th scope="col" className="hidden pb-1.5 text-left font-semibold @md:table-cell">Match</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.label} className="border-t border-border/40 align-top">
            <th scope="row" className="py-2 pr-2 text-left font-normal text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <row.icon className="size-3.5 shrink-0" aria-hidden />
                <span className="min-w-0">{row.label}</span>
              </span>
              <span className="mt-1.5 flex flex-col items-start @md:hidden">
                <FactorBadge row={row} />
              </span>
            </th>
            <td className={cn("break-words py-2 pr-2 text-[#c084fc]", !row.sans && "font-mono")}>{row.valueA}</td>
            <td className={cn("break-words py-2 pr-2 text-[#93c5fd]", !row.sans && "font-mono")}>{row.valueB}</td>
            <td className="hidden py-2 @md:table-cell">
              <FactorBadge row={row} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function formatReleaseDate(date: string | null): string {
  if (!date) return "Unknown";
  if (date.length === 4) return date;
  const [year, month, day] = date.split("-");
  if (!month) return year;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const m = months[parseInt(month, 10) - 1];
  if (day && day !== "01") return `${m} ${parseInt(day, 10)}, ${year}`;
  return `${m} ${year}`;
}

function formatDuration(ms: number) {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function sentenceCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// ─── Header ───────────────────────────────────────────────────────────────────

function TrackChip({
  slot,
  name,
  artist,
  image,
  bpm,
  camelot,
  onAddToSet,
}: {
  slot: 1 | 2;
  name?: string;
  artist?: string;
  image?: string | null;
  bpm: number | null;
  camelot: CamelotKey | null;
  onAddToSet?: () => void;
}) {
  const accent = TRACK_ACCENTS[slot];
  return (
    <div className="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 @2xl:grid-cols-[auto_auto_minmax(0,1fr)] @2xl:gap-x-2.5">
      <Artwork src={image} className="row-span-2 size-8 @2xl:size-10" />
      <p
        className="truncate text-[13px] font-semibold leading-tight text-foreground @2xl:col-span-2"
        title={artist ? `${name} — ${artist}` : name}
      >
        <span className="sr-only">Track {slot}: </span>
        {name ?? `Track ${slot}`}
      </p>
      <div className="col-start-2 flex min-w-0 items-center gap-1.5">
        <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
          {bpm != null ? `${bpm} BPM` : "BPM —"}
        </span>
        {camelot && (
          <span
            className={cn("shrink-0 rounded border px-1 py-px font-mono text-[10px] font-semibold leading-none", accent.text)}
            style={{ borderColor: `${accent.dot}66`, backgroundColor: `${accent.dot}1f` }}
          >
            {camelot.label}
          </span>
        )}
      </div>
      {onAddToSet && (
        <button
          type="button"
          onClick={onAddToSet}
          aria-label={`Add Track ${slot} to Set`}
          title={`Add Track ${slot} to Set`}
          className={cn(
            "col-start-3 row-span-2 row-start-1 inline-flex size-7 shrink-0 items-center justify-center gap-1 rounded-md border text-[11px] font-semibold transition-[colors,box-shadow,border-color] @2xl:row-span-1 @2xl:row-start-2 @2xl:h-6 @2xl:w-auto @2xl:justify-self-start @2xl:px-2",
            accent.button,
            FOCUS_RING
          )}
        >
          <ListPlus className="size-3.5" aria-hidden />
          <span className="hidden @2xl:inline">Add to Set</span>
        </button>
      )}
    </div>
  );
}

type ResultsTab = "overview" | "details" | "next";

const TAB_LABELS: Record<ResultsTab, string> = { overview: "Overview", details: "Details", next: "Next" };

/** Overview | Details | Next on phones: arrow keys move between tabs (WAI-ARIA tabs pattern). */
function ResultsTabs({
  tabs,
  active,
  onChange,
  idFor,
}: {
  tabs: ResultsTab[];
  active: ResultsTab;
  onChange: (tab: ResultsTab) => void;
  idFor: (tab: ResultsTab, part: "tab" | "panel") => string;
}) {
  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const index = tabs.indexOf(active);
    const next: Record<string, number> = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 };
    const target = event.key in next ? tabs[(next[event.key] + tabs.length) % tabs.length] : null;
    if (!target) return;
    event.preventDefault();
    onChange(target);
    document.getElementById(idFor(target, "tab"))?.focus();
  }

  return (
    <div
      role="tablist"
      aria-label="Compatibility results"
      onKeyDown={handleKeyDown}
      className="grid min-w-0 flex-1 auto-cols-fr grid-flow-col gap-0.5 rounded-lg border border-border p-0.5"
    >
      {tabs.map((tab) => {
        const selected = tab === active;
        return (
          <button
            key={tab}
            id={idFor(tab, "tab")}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={idFor(tab, "panel")}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab)}
            className={cn(
              "h-7 rounded-md text-xs font-semibold transition-colors",
              selected ? "bg-[#a855f7]/15 text-[#c084fc] ring-1 ring-[#a855f7]/40" : "text-muted-foreground hover:text-[#c084fc]",
              FOCUS_RING
            )}
          >
            {TAB_LABELS[tab]}
          </button>
        );
      })}
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export function CompatibilityCard({
  featuresA,
  featuresB,
  trackAId,
  trackBId,
  trackAName,
  trackAArtist,
  trackAImage,
  trackBName,
  trackBArtist,
  trackBImage,
  onAddToSetA,
  onAddToSetB,
  setlistMessage,
}: CompatibilityCardProps) {
  const camelotA = resolveCamelotKey(featuresA.camelot);
  const camelotB = resolveCamelotKey(featuresB.camelot);

  const hasBpm = featuresA.bpm != null && featuresB.bpm != null;
  const hasKey = Boolean(camelotA && camelotB);
  const hasCoreAnalysis = hasBpm && hasKey;

  const hasPopularity = featuresA.popularity > 0 && featuresB.popularity > 0;
  const hasDuration = featuresA.duration_ms > 0 && featuresB.duration_ms > 0;
  const hasGenres = featuresA.genres.length > 0 && featuresB.genres.length > 0;
  const hasReleaseDate = Boolean(featuresA.release_date && featuresB.release_date);

  const popScore = hasPopularity
    ? getPopularityCompatibility(featuresA.popularity, featuresB.popularity)
    : null;
  const durScore = hasDuration
    ? getDurationCompatibility(featuresA.duration_ms, featuresB.duration_ms)
    : null;
  const genreScore = hasGenres
    ? getGenreCompatibility(featuresA.genres, featuresB.genres)
    : null;
  const releaseScore = hasReleaseDate
    ? getReleaseDateCompatibility(featuresA.release_date, featuresB.release_date)
    : null;
  const bpmScore = hasBpm ? getBpmCompatibility(featuresA.bpm!, featuresB.bpm!) : null;
  const keyCompat = hasKey && camelotA && camelotB
    ? getKeyCompatibility(camelotA, camelotB)
    : null;

  const overall = hasCoreAnalysis && bpmScore != null && keyCompat
    ? computeOverallCompatibility(featuresA, featuresB)
    : null;

  const mixingTip = keyCompat ? getMixingTip(keyCompat) : null;
  const keyCompatStyle = keyCompat ? getKeyCompatStyle(keyCompat.type) : null;
  const scoreStyle = overall ? getCompatibilityScoreStyle(overall.score) : null;
  const bpmUnavailableNote =
    featuresA.needs_resolution || featuresB.needs_resolution
      ? "BPM unavailable — will resolve when Spotify rate limit clears"
      : "BPM and key unavailable for one or both tracks";

  const clash = camelotA && camelotB ? keysClash(camelotA, camelotB) : false;
  const showBridge =
    (keyCompat?.type === "incompatible" || keyCompat?.type === "adjacent") && camelotA && camelotB && trackAId && trackBId;
  const showNext = isNextTrackCompatType(keyCompat?.type) && camelotB && trackBId;

  // ── Comparison rows ──
  const coreRows: FactorRow[] = [
    {
      label: "BPM",
      icon: Zap,
      score: bpmScore ?? 50,
      valueA: featuresA.bpm != null ? `${featuresA.bpm} BPM` : "Unavailable",
      valueB: featuresB.bpm != null ? `${featuresB.bpm} BPM` : "Unavailable",
    },
    {
      label: "Musical Key",
      icon: KeyRound,
      score: keyCompat?.score ?? 50,
      badgeText: keyCompat?.label,
      badgeStyle: keyCompatStyle ?? undefined,
      valueA: camelotA ? camelotA.label : "Unavailable",
      valueB: camelotB ? camelotB.label : "Unavailable",
    },
  ];
  const moreRows = presentRows([
    durScore != null && {
      label: "Duration",
      icon: Clock,
      score: durScore,
      valueA: formatDuration(featuresA.duration_ms),
      valueB: formatDuration(featuresB.duration_ms),
    },
    releaseScore != null && {
      label: "Release Date",
      short: "Release",
      icon: Calendar,
      score: releaseScore,
      valueA: formatReleaseDate(featuresA.release_date),
      valueB: formatReleaseDate(featuresB.release_date),
    },
    popScore != null && {
      label: "Popularity",
      icon: TrendingUp,
      score: popScore,
      valueA: `${featuresA.popularity}/100`,
      valueB: `${featuresB.popularity}/100`,
    },
  ]);
  const hasArtistGenres = featuresA.genres.length > 0 || featuresB.genres.length > 0;
  const genreRows = presentRows([
    genreScore != null && {
      label: "Genre Match",
      icon: Tag,
      score: genreScore,
      valueA: featuresA.genres.slice(0, 2).join(", "),
      valueB: featuresB.genres.slice(0, 2).join(", "),
    },
    {
      label: "Artist Genres",
      icon: Music,
      sans: true,
      valueA: featuresA.genres.join(", ") || "—",
      valueB: featuresB.genres.join(", ") || "—",
    },
  ]);
  const allGenres = [...new Set([...featuresA.genres, ...featuresB.genres])];

  // ── Layout ──
  const isPhone = useMediaQuery("(max-width: 767px)");
  const layout = useSectionLayout({
    verdict: true,
    weighting: false,
    ...(camelotA && camelotB ? { keyShift: clash } : {}),
    wheel: !isPhone,
    comparison: true,
    ...(moreRows.length > 0 ? { moreFactors: false } : {}),
    ...(hasArtistGenres ? { genres: false } : {}),
    ...(showBridge || showNext ? { next: true } : {}),
    apis: false,
  });
  const tabs: ResultsTab[] = showBridge || showNext ? ["overview", "details", "next"] : ["overview", "details"];
  const [selectedTab, setSelectedTab] = useState<ResultsTab>("overview");
  const activeTab = tabs.includes(selectedTab) ? selectedTab : "overview";
  const tabsId = useId();
  const idFor = (tab: ResultsTab, part: "tab" | "panel") => `${tabsId}-${tab}-${part}`;
  const panel = (tab: ResultsTab) =>
    isPhone
      ? { role: "tabpanel", id: idFor(tab, "panel"), "aria-labelledby": idFor(tab, "tab"), hidden: activeTab !== tab }
      : {};

  return (
    <SectionLayoutProvider value={layout}>
      <div className="@container flex min-w-0 max-w-full flex-col gap-3">
        <h2 className="sr-only">Compatibility Analysis</h2>

        {/* Sticky header: both tracks, Add to Set, layout control, tabs on phones */}
        <div
          className="sticky top-2 z-40 flex flex-col gap-2 rounded-xl border border-border p-2 shadow-[0_8px_24px_rgba(0,0,0,0.45)] backdrop-blur-md"
          style={{ ...cohesiveSurfaceStyle(), backgroundColor: "rgba(9, 9, 11, 0.85)" }}
        >
          {/* Narrow (phones): the two tracks stack, so neither title is cut to a few letters. */}
          <div className="flex min-w-0 flex-col gap-1.5 @md:flex-row @md:items-center @md:gap-2 @3xl:gap-3">
            <TrackChip
              slot={1}
              name={trackAName}
              artist={trackAArtist}
              image={trackAImage}
              bpm={featuresA.bpm}
              camelot={camelotA}
              onAddToSet={onAddToSetA}
            />
            <ArrowRight className="hidden size-4 shrink-0 text-muted-foreground/70 @md:block" aria-hidden />
            <TrackChip
              slot={2}
              name={trackBName}
              artist={trackBArtist}
              image={trackBImage}
              bpm={featuresB.bpm}
              camelot={camelotB}
              onAddToSet={onAddToSetB}
            />
            {!isPhone && <SectionLayoutControl className="ml-2" />}
          </div>
          {isPhone && (
            <div className="flex items-center gap-2">
              <ResultsTabs tabs={tabs} active={activeTab} onChange={setSelectedTab} idFor={idFor} />
              <SectionLayoutControl />
            </div>
          )}
          <p role="status" className="text-center text-xs text-emerald-400 empty:hidden">
            {setlistMessage}
          </p>
        </div>

        {/* Verdict row */}
        <div
          {...panel("overview")}
          className="grid min-w-0 items-stretch gap-3 @xl:grid-cols-[minmax(0,1fr)_15rem] @4xl:grid-cols-[minmax(0,1fr)_18rem]"
        >
          <div className="flex min-w-0 flex-col gap-3">
            <CollapsibleSection
              id="verdict"
              title="Verdict"
              icon={Gauge}
              summary={
                overall && scoreStyle
                  ? `${overall.score}/100 ${scoreStyle.label}${keyCompat ? ` · ${keyCompat.label}` : ""}`
                  : "Needs BPM and key"
              }
              warning={
                overall && overall.score < 70 ? scoreStyle!.color : clash && keyCompatStyle ? keyCompatStyle.color : null
              }
              grow
              bodyClassName="flex flex-col"
            >
              <div className="@container/verdict flex flex-1 items-center">
                <div className="grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-2 @lg/verdict:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)]">
                  <div className="row-span-2">
                    {overall ? <ScoreRing score={overall.score} size={96} /> : <InsufficientScorePlaceholder size={96} />}
                  </div>
                  {overall && scoreStyle && (
                    <p
                      className="self-end text-base font-semibold leading-tight @lg/verdict:col-span-2"
                      style={{ color: scoreStyle.color }}
                    >
                      {scoreStyle.label}
                    </p>
                  )}
                  {keyCompat && keyCompatStyle && (
                    <div
                      className="self-stretch rounded-lg border px-3 py-2"
                      style={{ backgroundColor: keyCompatStyle.bg, borderColor: keyCompatStyle.border }}
                    >
                      <p className="text-sm font-semibold" style={{ color: keyCompatStyle.color }}>
                        {keyCompat.label}
                      </p>
                      <p className="mt-0.5 text-xs leading-snug" style={{ color: keyCompatStyle.color, opacity: 0.85 }}>
                        {keyCompat.description}
                      </p>
                    </div>
                  )}
                  <div
                    className={cn(
                      "self-stretch rounded-lg border border-border/60 px-3 py-2 @lg/verdict:col-span-1",
                      keyCompat ? "col-span-2" : "col-start-2"
                    )}
                  >
                    <p className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
                      <Lightbulb className="size-3.5" aria-hidden />
                      Mixing Tip
                    </p>
                    <p
                      className="mt-0.5 text-xs leading-snug"
                      style={{ color: keyCompatStyle ? keyCompatStyle.color : "oklch(0.55 0.04 265)" }}
                    >
                      {mixingTip ?? "BPM and key data needed for a mixing tip."}
                    </p>
                  </div>
                </div>
              </div>
              <CollapsibleSection
                id="weighting"
                variant="group"
                title="Score weighting"
                icon={Info}
                summary={
                  overall ? `${overall.factorCount} of ${COMPATIBILITY_FACTOR_TOTAL} factors` : "Needs BPM and key"
                }
                className="mt-2"
              >
                <p className="text-xs leading-snug text-muted-foreground">
                  {overall
                    ? `Scored on ${overall.factorCount} of ${COMPATIBILITY_FACTOR_TOTAL} factors. ${overall.weightingText}.`
                    : "BPM and key are required to produce a compatibility score."}
                </p>
              </CollapsibleSection>
            </CollapsibleSection>

            {camelotA && camelotB && (
              <KeyShiftSection from={camelotA} to={camelotB} fromBpm={featuresA.bpm} toBpm={featuresB.bpm} />
            )}
          </div>

          <CollapsibleSection
            id="wheel"
            title="Camelot Wheel"
            icon={Disc3}
            summary={camelotA && camelotB ? `${camelotA.label} → ${camelotB.label}` : "Needs both keys"}
          >
            {camelotA && camelotB ? (
              <CamelotWheel keyA={camelotA} keyB={camelotB} />
            ) : (
              <CamelotWheel disabled comingSoonNote={bpmUnavailableNote} />
            )}
          </CollapsibleSection>
        </div>

        {/* Comparison + What's Next / Bridge Tracks */}
        {/* On phones the two panels are tabs: `contents` keeps a hidden one from leaving a gap. */}
        <div className={cn("grid min-w-0 items-start gap-3 @3xl:grid-cols-2", isPhone && "contents")}>
          <div {...panel("details")} className="min-w-0">
            <CollapsibleSection
              id="comparison"
              title="Track Comparison"
              icon={Activity}
              summary={`BPM ${factorBadge(coreRows[0])!.label.toLowerCase()} · ${keyCompat?.label ?? "key unavailable"}`}
              warning={factorWarning([...coreRows, ...moreRows, ...genreRows])}
              className="@container"
            >
              <ComparisonTable rows={coreRows} caption="BPM and key" showHeader />
              {moreRows.length > 0 && (
                <CollapsibleSection
                  id="moreFactors"
                  variant="group"
                  title="More factors"
                  icon={SlidersHorizontal}
                  summary={summarizeFactors(moreRows)}
                  warning={factorWarning(moreRows)}
                >
                  <ComparisonTable rows={moreRows} caption="More factors" />
                </CollapsibleSection>
              )}
              {hasArtistGenres && (
                <CollapsibleSection
                  id="genres"
                  variant="group"
                  title="Genres"
                  icon={Tag}
                  summary={sentenceCase(allGenres.join(", "))}
                  warning={factorWarning(genreRows)}
                >
                  <ComparisonTable rows={genreRows} caption="Genres" />
                </CollapsibleSection>
              )}
            </CollapsibleSection>
          </div>

          {showBridge && (
            <div {...panel("next")} className="min-w-0">
              <BridgeTracksSection
                trackAId={trackAId}
                trackBId={trackBId}
                trackAName={trackAName}
                trackAArtist={trackAArtist}
                trackAImage={trackAImage}
                trackBName={trackBName}
                trackBArtist={trackBArtist}
                trackBImage={trackBImage}
                camelotA={camelotA}
                camelotB={camelotB}
                bpmA={featuresA.bpm}
                bpmB={featuresB.bpm}
              />
            </div>
          )}
          {showNext && (
            <div {...panel("next")} className="min-w-0">
              <NextTrackSection
                pairedWith={trackAId ? { spotify_id: trackAId, name: trackAName, artist: trackAArtist } : undefined}
                trackBId={trackBId}
                trackBName={trackBName}
                trackBArtist={trackBArtist}
                trackBReleaseDate={featuresB.release_date}
                camelotB={camelotB}
                bpmB={featuresB.bpm}
              />
            </div>
          )}
        </div>

        <CollapsibleSection
          id="apis"
          title="Live APIs"
          icon={Radio}
          summary={`${LIVE_API_SOURCES.length} sources`}
        >
          <SourceBadgesFooter variant="inline" />
        </CollapsibleSection>
      </div>
    </SectionLayoutProvider>
  );
}
