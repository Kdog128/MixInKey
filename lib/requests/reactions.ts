/**
 * Crowd tap reactions (🔥 / ❄️ / 🙌), pure: adding batches up, per-track
 * totals from the perform log, and the shares the DJ's meter draws.
 *
 * A guest's page batches taps and sends `counts`; the server logs each batch
 * as one `crowd_reaction` event at the playing track's position (payload
 * `{ counts }`). Totals per track are the sum over those events, which is
 * what the DJ's live meter shows for now playing and what Phase 6's review
 * reads per track (`tallyReactions`).
 *
 * Key exports: `addCounts`, `totalTaps`, `countsFromPayload`,
 * `tallyReactions`, `TrackReactions`, `meterShares`, `crowdMood`.
 */
import { EMPTY_COUNTS, REACTIONS, type ReactionCounts, type ReactionKind } from "@/lib/requests/model";

export const addCounts = (a: ReactionCounts, b: ReactionCounts): ReactionCounts => ({ fire: a.fire + b.fire, ice: a.ice + b.ice, hands: a.hands + b.hands });

export const totalTaps = (counts: ReactionCounts) => counts.fire + counts.ice + counts.hands;

const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);

/** A logged event's `{ counts }`; anything malformed counts as no taps. */
export function countsFromPayload(payload: unknown): ReactionCounts {
  const counts = (payload as { counts?: Record<string, unknown> } | null)?.counts;
  return counts && typeof counts === "object" ? { fire: count(counts.fire), ice: count(counts.ice), hands: count(counts.hands) } : { ...EMPTY_COUNTS };
}

export interface TrackReactions {
  position: number;
  spotify_id: string | null;
  counts: ReactionCounts;
}

/** Per-track totals from a session's events (any order), by position. */
export function tallyReactions(events: readonly { type: string; position: number | null; spotify_id: string | null; payload: unknown }[]): TrackReactions[] {
  const byPosition = new Map<number, TrackReactions>();
  for (const event of events) {
    if (event.type !== "crowd_reaction" || event.position == null) continue;
    const current = byPosition.get(event.position) ?? { position: event.position, spotify_id: event.spotify_id, counts: { ...EMPTY_COUNTS } };
    byPosition.set(event.position, { ...current, counts: addCounts(current.counts, countsFromPayload(event.payload)) });
  }
  return [...byPosition.values()].sort((a, b) => a.position - b.position);
}

/** Each reaction's share of the taps (0–1), for the meter's bar; all 0 with no taps. */
export function meterShares(counts: ReactionCounts): Record<ReactionKind, number> {
  const total = totalTaps(counts);
  return Object.fromEntries(REACTIONS.map(({ kind }) => [kind, total ? counts[kind] / total : 0])) as Record<ReactionKind, number>;
}

/** The room in a word once a few taps are in: the leading reaction, or null while it's quiet or split. */
export function crowdMood(counts: ReactionCounts, { minTaps = 3 } = {}): ReactionKind | null {
  if (totalTaps(counts) < minTaps) return null;
  const [first, second] = REACTIONS.map(({ kind }) => kind).sort((a, b) => counts[b] - counts[a]);
  return counts[first] > counts[second] ? first : null;
}
