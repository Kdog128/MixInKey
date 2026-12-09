/**
 * The Prep checklist for a gig: every track owned, no missing BPM or key,
 * no red transitions left (or each one acknowledged), and an export done.
 * When all four hold the gig is ready to move to "prepped". Pure; the gig
 * page's Prep section and `/prep` render it.
 *
 * - Owned: every track of the subject (the set, else the pool) is in the
 *   last library scan's `owned` list. Never scanned → not done.
 * - BPM/key: every track has both. Low-confidence readings are listed as
 *   worth a check (an uploaded file can replace them) but don't block.
 * - Transitions: each "hard" mix badge (Hard Transition: clashing keys or a
 *   6+ BPM jump, red everywhere) between consecutive tracks is either in
 *   `prep.acknowledged` or `handled` (e.g. an RMX moment marked done or
 *   dismissed on the planner).
 * - Export: any export was downloaded.
 *
 * With no tracks (no set, nothing dug yet) the first three aren't done: an
 * empty gig has nothing to prep.
 *
 * Key exports: `prepChecklist`, `PrepChecklist`, `PrepItem`, `PrepItemId`,
 * `HardTransition`, `PREP_ITEM_LABELS`.
 */
import { mixBadge, type MixBadge } from "@/lib/mix-badges";
import { transitionKey, type GigPrep, type PrepSubject, type PrepTrack } from "@/lib/prep/model";

export type PrepItemId = "owned" | "analysed" | "transitions" | "exported";

export const PREP_ITEM_LABELS: Record<PrepItemId, string> = {
  owned: "All tracks owned",
  analysed: "No missing BPM or key",
  transitions: "No red transitions left",
  exported: "Export done",
};

export interface PrepItem {
  id: PrepItemId;
  label: string;
  done: boolean;
  /** One line on where it stands, e.g. "You own 14 of 18; 4 to buy." */
  detail: string;
}

export interface HardTransition {
  key: string;
  /** Index of `from` in the subject's tracks. */
  index: number;
  from: PrepTrack;
  to: PrepTrack;
  badge: MixBadge;
  acknowledged: boolean;
}

export interface PrepChecklist {
  items: PrepItem[];
  /** Every item done (and there are tracks). */
  complete: boolean;
  /** Subject tracks the library scan didn't find (all of them before a scan). */
  toBuy: PrepTrack[];
  missingBpmKey: PrepTrack[];
  lowConfidence: PrepTrack[];
  hard: HardTransition[];
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const NO_TRACKS = "No tracks to check yet.";

function ownedItem(tracks: PrepTrack[], prep: GigPrep, toBuy: PrepTrack[]): PrepItem {
  const owned = tracks.length - toBuy.length;
  const detail =
    tracks.length === 0
      ? NO_TRACKS
      : !prep.scanned
        ? "Scan your music folder to see what you already own."
        : toBuy.length === 0
          ? `You own all ${tracks.length}.`
          : `You own ${owned} of ${tracks.length}; ${toBuy.length} to buy.`;
  return { id: "owned", label: PREP_ITEM_LABELS.owned, done: tracks.length > 0 && Boolean(prep.scanned) && toBuy.length === 0, detail };
}

export function prepChecklist(subject: PrepSubject, prep: GigPrep, handled: ReadonlySet<string> = new Set()): PrepChecklist {
  const { tracks } = subject;
  const owned = new Set(prep.owned);
  const acknowledged = new Set(prep.acknowledged);
  const toBuy = tracks.filter((t) => !owned.has(t.key));
  const missingBpmKey = tracks.filter((t) => t.bpm == null || !(t.camelot || t.musical_key));
  const lowConfidence = tracks.filter((t) => t.confidence === "low" && !missingBpmKey.includes(t));
  const hard = tracks.slice(1).flatMap((to, i): HardTransition[] => {
    const from = tracks[i];
    const badge = mixBadge(from, to);
    if (badge?.tone !== "hard") return [];
    const key = transitionKey(from, to);
    return [{ key, index: i, from, to, badge, acknowledged: acknowledged.has(key) || handled.has(key) }];
  });
  const open = hard.filter((t) => !t.acknowledged).length;
  const none = tracks.length === 0;

  const items: PrepItem[] = [
    ownedItem(tracks, prep, toBuy),
    {
      id: "analysed",
      label: PREP_ITEM_LABELS.analysed,
      done: !none && missingBpmKey.length === 0,
      detail: none
        ? NO_TRACKS
        : missingBpmKey.length > 0
          ? `${plural(missingBpmKey.length, "track")} without a BPM or key.`
          : lowConfidence.length > 0
            ? `Every track has both; ${plural(lowConfidence.length, "low-confidence reading")} worth a check.`
            : "Every track has a BPM and key.",
    },
    {
      id: "transitions",
      label: PREP_ITEM_LABELS.transitions,
      done: !none && open === 0,
      detail: none
        ? NO_TRACKS
        : hard.length === 0
          ? "No hard transitions."
          : open === 0
            ? `${plural(hard.length, "hard transition")}, all acknowledged.`
            : `${plural(open, "hard transition")} to fix or acknowledge.`,
    },
    {
      id: "exported",
      label: PREP_ITEM_LABELS.exported,
      done: prep.exported != null,
      detail: prep.exported ? "Downloaded." : "Export for Rekordbox, a playlist or a buy list.",
    },
  ];
  return { items, complete: items.every((item) => item.done), toBuy, missingBpmKey, lowConfidence, hard };
}
