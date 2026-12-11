/**
 * What the Dig UI shows, derived from the API's shapes: the research status
 * line (Krate §3.5's status bar), the pool counters, skeleton rows while
 * research streams, the gig header's meta line, the reaction buttons' copy
 * (Krate §6), confidence and preview labels, and an optimistic reorder.
 * Pure; the components in `components/dig/` render these.
 *
 * Key exports: `REACTIONS`, `ReactionSpec`, `researchStatus`, `countsLine`,
 * `checkedCount`, `skeletonRows`, `gigMetaLine`, `confidenceTooltip`, `previewLine`,
 * `moveItem`, `poolIds`, `dropIndex`, `WILDCARD_LABEL`, `DIGGING_COPY`.
 */
import { parseMusicalKeyString } from "@/lib/camelot";
import { popularityLabel, type BriefSettings } from "@/lib/dig/brief";
import { POOL_SIZE, type DigView, type Reaction, type ResearchRunView } from "@/lib/dig/model";

export const WILDCARD_LABEL = "Deliberately outside your usual taste, still fits the brief.";

/** The empty pool while the first dig runs. */
export const DIGGING_COPY =
  "Three parallel web searches, then every candidate is checked against Spotify and MixInKey's BPM/key providers. Tracks land here as they are verified.";

export interface ReactionSpec {
  reaction: Reaction;
  emoji: string;
  label: string;
  hint: string;
  /** Removes the track from the pool (disabled on locked tracks). */
  removes: boolean;
}

/** Krate's four reactions, in its button order 🔥 👍 👎 🧊. */
export const REACTIONS: readonly ReactionSpec[] = [
  { reaction: "fire", emoji: "🔥", label: "Fire", hint: "Keep + find more like this", removes: false },
  { reaction: "keep", emoji: "👍", label: "Keep", hint: "Keep, no effect on curation", removes: false },
  { reaction: "skip", emoji: "👎", label: "Skip", hint: "Remove, no effect on curation", removes: true },
  { reaction: "ice", emoji: "🧊", label: "Ice", hint: "Remove + find less like this", removes: true },
];

export type ResearchTone = "busy" | "refilling" | "failed" | "ready" | "idle";

/** The status bar: a spinner + stage while a dig runs, the run's error when it failed, else "Pool ready". */
export function researchStatus(dig: Pick<DigView, "run" | "refill" | "refilling" | "pool">): { tone: ResearchTone; text: string } {
  const { run } = dig;
  if (run?.active) return { tone: "busy", text: run.stage || "Researching…" };
  if (dig.refilling) return { tone: "refilling", text: dig.refill?.stage || "Refilling the bench…" };
  if (run?.status === "failed") return { tone: "failed", text: run.error || "Research failed. Re-dig to try again." };
  if (!run && dig.pool.length === 0) return { tone: "idle", text: "Not dug yet" };
  return { tone: "ready", text: "Pool ready" };
}

/** Krate's "{n}/50 pool · {b} bench · {s} ✨ · {f} 🔥 · {l} locked". */
export function countsLine(counts: DigView["counts"]): string {
  return `${counts.pool}/${counts.target} pool · ${counts.bench} bench · ${counts.wildcards} ✨ · ${counts.fire} 🔥 · ${counts.locked} locked`;
}

/** Candidates checked so far: the cursor moves per chunk, so count verified + rejected tracks as they land. */
export function checkedCount(run: Pick<ResearchRunView, "progress" | "counts">): number {
  return Math.min(run.progress.total, Math.max(run.progress.done, run.counts.verified + run.counts.rejected));
}

/** Placeholder rows under a partial pool while research streams (Krate: min(4, 50 − n)). */
export function skeletonRows(run: ResearchRunView | null, poolLength: number): number {
  if (!run?.active || poolLength === 0) return 0;
  return Math.max(0, Math.min(4, POOL_SIZE - poolLength));
}

const DATE_FORMAT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Krate's header meta: "{theme || Gig} · {crowd} · {ages} · energy {min}→{max} · {date}", plus the popularity lean. */
export function gigMetaLine(settings: BriefSettings, gigDate: string | null): string {
  const theme = settings.theme && settings.theme !== "No theme" ? settings.theme : "Gig";
  const ages =
    settings.ageMin != null || settings.ageMax != null
      ? `${settings.ageMin ?? 18}–${settings.ageMax ?? 60}${(settings.ageMax ?? 60) >= 60 ? "+" : ""}`
      : null;
  const energy =
    settings.energyMin != null || settings.energyMax != null ? `energy ${settings.energyMin ?? 1}→${settings.energyMax ?? 10}` : null;
  const date = gigDate ? DATE_FORMAT.format(new Date(`${gigDate}T00:00:00Z`)) : null;
  return [theme, settings.crowdType, ages, energy, settings.popularity != null ? popularityLabel(settings.popularity) : null, date]
    .filter(Boolean)
    .join(" · ");
}

/** The confidence popover's first line; the track's `note` follows it. */
export function confidenceTooltip(confidence: string | null): string {
  return confidence
    ? `BPM/key confidence: ${confidence}. High means a MixInKey provider and a second source agree.`
    : "BPM/key confidence: unknown.";
}

/** The player bar's second line: "30s preview · Deezer · 124 BPM · 8A (Am)". */
export function previewLine(track: { preview_provider: string | null; bpm: number | null; camelot: string | null }): string {
  const key = track.camelot ? parseMusicalKeyString(track.camelot) : null;
  const provider = track.preview_provider === "deezer" ? "Deezer" : track.preview_provider === "spotify" ? "Spotify" : null;
  return [
    "30s preview",
    provider,
    track.bpm != null ? `${Math.round(track.bpm)} BPM` : null,
    key ? `${key.label} (${key.musicalKey})` : track.camelot,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** `items` with the one at `from` moved to `to` (a drag within a list). */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = items.slice();
  const [moved] = next.splice(from, 1);
  if (moved !== undefined) next.splice(to, 0, moved);
  return next;
}

export const poolIds = (pool: readonly { id: string }[]) => pool.map((track) => track.id);

/**
 * Where a drop made on `shown` (the list on screen when the drag started)
 * lands in `live` (the list now, after polls brought in or took out tracks):
 * right after the track it was dropped after. For a track moved within the
 * list (`draggedId`), an index in `live` without it (`moveItem`'s `to`); for
 * one from elsewhere, an insert index. The same index when that track is gone.
 */
export function dropIndex(shown: readonly { id: string }[], live: readonly { id: string }[], to: number, draggedId: string | null = null): number {
  const others = (list: readonly { id: string }[]) => (draggedId ? list.filter((track) => track.id !== draggedId) : list);
  const rest = others(live);
  if (to <= 0) return 0;
  const after = others(shown)[to - 1];
  const at = after ? rest.findIndex((track) => track.id === after.id) : -1;
  return at >= 0 ? at + 1 : Math.min(to, rest.length);
}
