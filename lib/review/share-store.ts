/**
 * The share links of a gig, server side (Phase 6): the owner's read-only
 * links to the played set's tracklist (`/t/<token>`, scope `tracklist`) and
 * to the pool (`/s/<token>`, scope `pool`), and what a stranger's token
 * opens.
 *
 * - `shareLink`: the gig's live link for a scope (minted on first ask, or a
 *   fresh one with the old ones revoked on `rotate`); `currentShareLink`
 *   (null while off); `revokeShareLinks` turns the scope off. The gig must
 *   be the caller's (`getGig`), and every query filters by their client_id
 *   (the routes use the service key). Token plumbing: `lib/share-tokens.ts`.
 * - `readShare`: a token's public view through the migrations' security
 *   definer functions only — `shared_tracklist` (a tracklist token, built by
 *   `tracklistView`) or `shared_gig` (a pool token, `poolShareView`) — or
 *   null for an unknown, revoked or expired token. A pool token never opens
 *   the tracklist, and the API never serves a tracklist token's pool. When
 *   `shared_tracklist` isn't in the database yet, pool links still work and
 *   a tracklist token answers `needs_migration`.
 *
 * Errors are `GigStoreError`s (`needs_migration`, `not_found`, `db`), mapped
 * by `withGigsDb`. Used by `app/api/gigs/[id]/share` and
 * `app/api/share/[token]`. Key exports: `shareLink`, `currentShareLink`,
 * `revokeShareLinks`, `readShare`, `sharePath`, `GigShareScope`,
 * `SHARE_NEEDS_MIGRATION_MESSAGE`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingSchemaError, warnMissingSchemaOnce } from "@/lib/db-errors";
import { getGig, GigStoreError } from "@/lib/gigs/store";
import { poolShareView, tracklistView, type SharedPoolRow, type SharedTracklistRow, type ShareView } from "@/lib/review/share";
import { currentShareToken, liveShareToken, revokeShareTokens } from "@/lib/share-tokens";

type Db = Pick<SupabaseClient, "from" | "rpc">;
type DbError = { code?: string; message: string };

export type GigShareScope = "tracklist" | "pool";

export const SHARE_NEEDS_MIGRATION_MESSAGE = "Share links need a database update that hasn't been applied to this site yet.";

function fail(error: DbError, context: string): never {
  if (isMissingSchemaError(error)) {
    warnMissingSchemaOnce("share", error);
    throw new GigStoreError("needs_migration", SHARE_NEEDS_MIGRATION_MESSAGE);
  }
  console.error(`[share] ${context} failed:`, error.message);
  throw new GigStoreError("db", error.message);
}

/** The public page of a link: `/t/<token>` (tracklist) or `/s/<token>` (pool). Stable — Phase 14's feed links to it. */
export const sharePath = (scope: GigShareScope, token: string) => `/${scope === "tracklist" ? "t" : "s"}/${token}`;

export async function shareLink(db: Db, clientId: string, gigId: string, scope: GigShareScope, { rotate = false, now = new Date() } = {}): Promise<string> {
  await getGig(db, clientId, gigId);
  return liveShareToken(db, clientId, { gig_id: gigId }, scope, fail, { rotate, now });
}

export async function currentShareLink(db: Db, clientId: string, gigId: string, scope: GigShareScope, now = new Date()): Promise<string | null> {
  await getGig(db, clientId, gigId);
  return currentShareToken(db, clientId, { gig_id: gigId }, scope, fail, now);
}

export async function revokeShareLinks(db: Db, clientId: string, gigId: string, scope: GigShareScope, now = new Date()): Promise<void> {
  await getGig(db, clientId, gigId);
  await revokeShareTokens(db, clientId, { gig_id: gigId }, scope, fail, now);
}

/** What `token` opens, or null for an unknown, revoked or expired token. */
export async function readShare(db: Db, token: string): Promise<ShareView | null> {
  const tracklist = await db.rpc("shared_tracklist", { p_token: token });
  let tracklistMissing = false;
  if (tracklist.error) {
    if (!isMissingSchemaError(tracklist.error)) fail(tracklist.error, "read tracklist");
    warnMissingSchemaOnce("share", tracklist.error);
    tracklistMissing = true;
  } else if (tracklist.data) {
    return { kind: "tracklist", tracklist: tracklistView(tracklist.data as SharedTracklistRow) };
  }

  const pool = await db.rpc("shared_gig", { p_token: token });
  if (pool.error) fail(pool.error, "read pool");
  const row = pool.data as SharedPoolRow | null;
  if (row?.scope === "pool") return { kind: "pool", pool: poolShareView(row) };
  if (row && tracklistMissing) throw new GigStoreError("needs_migration", SHARE_NEEDS_MIGRATION_MESSAGE);
  return null;
}
