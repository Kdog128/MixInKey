/**
 * What a library scan saves on a gig's Prep state (`gigs.prep`): the
 * tracks it found in the DJ's folder (`owned`) and a summary (`scanned`:
 * folder, when, how many of how many). Pure; `useLibraryMatch` saves the
 * patch in the background whenever it differs from what the gig has.
 *
 * Key exports: `scanPatch`.
 */
import type { GigPrep, GigPrepPatch } from "@/lib/prep/model";

/**
 * The Prep patch for a scan over `keys` (the gig's `trackKey`s, repeats
 * allowed), or null when the gig already has it: the same owned tracks, the
 * same scan and the same track count. Adding or removing a track that isn't
 * owned changes only the count, and that's saved too.
 */
export function scanPatch(prep: GigPrep, keys: readonly string[], owns: (key: string) => boolean, scan: { folder: string; at: string }): GigPrepPatch | null {
  const unique = [...new Set(keys)];
  const owned = unique.filter(owns);
  const scanned = { folder: scan.folder, at: scan.at, owned: owned.length, total: unique.length };
  const same = owned.join("\n") === prep.owned.join("\n") && prep.scanned?.at === scanned.at && prep.scanned.total === scanned.total;
  return same ? null : { owned, scanned };
}
