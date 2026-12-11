/**
 * The track graveyard (brief Phase 6 item 3): every track that got iced in
 * Dig, skipped at the decks or sat in a played gig's pool and never got
 * played, laid out in three plots for `/review/graveyard`. Pure; the server
 * gathers the rows (`lib/graveyard/store.ts` `loadArchive`).
 *
 * A track rests in one plot only — iced before skipped before never played —
 * with how often it happened there and on which nights. Tracks the DJ has
 * since put on a list (always: brought back; never: laid to rest on purpose,
 * shown as its own list) are not buried. A grave whose track sits in an
 * upcoming gig's pool or bench says so (`back_in`): it has risen. Each plot
 * lists the buried before the risen, the most-repeated first, then the most
 * recent.
 *
 * Key exports: `buildArchive`, `Grave`, `GraveTrack`, `GraveReason`,
 * `GraveyardArchive`, `ArchiveInput`, `PLOT_ORDER`.
 */
import type { GraveyardLists } from "@/lib/graveyard/model";
import { graveyardIndex } from "@/lib/graveyard/model";
import type { ReviewedSet } from "@/lib/review/patterns";

export type GraveReason = "iced" | "skipped" | "never_played";
export const PLOT_ORDER: readonly GraveReason[] = ["iced", "skipped", "never_played"];

export interface GraveTrack {
  spotify_id: string;
  title: string;
  artist: string;
  mix: string | null;
  artwork_url: string | null;
  bpm: number | null;
  camelot: string | null;
  preview_url: string | null;
  duration_ms: number | null;
}

export interface Grave {
  reason: GraveReason;
  track: GraveTrack;
  /** Gigs it was iced in, times it was skipped, or pools it sat in unplayed. */
  count: number;
  /** The nights, newest first. */
  gigs: string[];
  /** When it last happened (ISO), for ordering. */
  at: string;
  /** Upcoming gigs whose pool or bench has it again (ids). */
  back_in: string[];
}

/** A gig a grave can be brought back into (not played yet). */
export interface ReviveTarget {
  id: string;
  name: string;
  gig_date: string | null;
}

export interface GraveyardArchive {
  graves: Grave[];
  lists: GraveyardLists;
  targets: ReviveTarget[];
}

export interface ArchiveInput {
  /** Played sets (`playedSets`): their skips, plays and pools. */
  sets: readonly ReviewedSet[];
  /** Pool rows of the played gigs (with artwork), by gig id. */
  pools: ReadonlyMap<string, readonly GraveTrack[]>;
  /** Dig 🧊s still standing (the latest Dig reaction per gig and track). */
  iced: readonly { gig: string; at: string; track: GraveTrack }[];
  lists: GraveyardLists;
  /** Upcoming gigs' ids by the spotify_ids in their pools and benches. */
  revived: ReadonlyMap<string, readonly string[]>;
  targets: ReviveTarget[];
}

const setDate = (set: ReviewedSet) => (set.log.started_at != null ? new Date(set.log.started_at).toISOString() : (set.date ?? ""));

export function buildArchive({ sets, pools, iced, lists, revived, targets }: ArchiveInput): GraveyardArchive {
  const index = graveyardIndex(lists);
  const graves = new Map<string, Grave>();
  const bury = (reason: GraveReason, track: GraveTrack, gig: string, at: string) => {
    if (!track.spotify_id || index.listOf(track)) return;
    const grave = graves.get(track.spotify_id);
    if (grave && grave.reason !== reason) return;
    if (!grave) return void graves.set(track.spotify_id, { reason, track, count: 1, gigs: [gig], at, back_in: [...(revived.get(track.spotify_id) ?? [])] });
    grave.count += 1;
    if (!grave.gigs.includes(gig)) grave.gigs.push(gig);
    if (at > grave.at) grave.at = at;
  };

  for (const { gig, at, track } of [...iced].sort((a, b) => b.at.localeCompare(a.at))) bury("iced", track, gig, at);

  const newest = [...sets].sort((a, b) => setDate(b).localeCompare(setDate(a)));
  for (const set of newest) {
    for (const { track, at } of set.log.skipped) {
      if (!track) continue;
      bury("skipped", { spotify_id: track.spotify_id, title: track.name, artist: track.artist, mix: null, artwork_url: track.image, bpm: track.bpm, camelot: track.camelot_label, preview_url: null, duration_ms: track.duration_ms }, set.name, new Date(at).toISOString());
    }
  }

  const played = new Set(sets.flatMap((set) => set.log.played.map((p) => p.track.spotify_id)));
  for (const set of newest) {
    for (const track of pools.get(set.gig_id) ?? []) if (!played.has(track.spotify_id)) bury("never_played", track, set.name, setDate(set));
  }

  const risen = (grave: Grave) => Number(grave.back_in.length > 0);
  const ordered = [...graves.values()].sort(
    (a, b) => PLOT_ORDER.indexOf(a.reason) - PLOT_ORDER.indexOf(b.reason) || risen(a) - risen(b) || b.count - a.count || b.at.localeCompare(a.at)
  );
  return { graves: ordered, lists, targets };
}
