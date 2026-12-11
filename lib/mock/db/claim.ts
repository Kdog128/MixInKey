/**
 * Mock mode's emulation of the accounts migration's functions
 * (`supabase/migrations/20261209046000_accounts_claim.sql`):
 * `client_data_counts`, `account_claim_preview` and `claim_client_data`,
 * with the same answers and the same rules — first claim links without
 * moving, a repeat is 'already' with the recorded result, another account
 * gets 'taken', a second device gets 'needs_merge' until it merges, and a
 * merge re-keys `client_id` on every per-visitor table while the account's
 * favorites and taste profile win over the device's duplicates (kept, not
 * deleted; the device's 🔥/🧊 then come as learned under no profile). The
 * device's backup link is turned off and stays behind (20261209150000).
 *
 * Postgres serialises claims with advisory locks; here each call runs to the
 * end synchronously on one thread, which gives the same guarantee: two
 * claims can't interleave. Bad input throws `RpcError` (22023), which the
 * mock client turns into a PostgREST-style error.
 *
 * Used by `lib/mock/db/client.ts` (`RPC`). Key exports: `CLAIM_RPC`, `RpcError`.
 */
import { ensureClientSeeded, markDirty, mockDb } from "@/lib/mock/db/store";
import { MOCK_TABLES, type MockTables, type Row, type TableName } from "@/lib/mock/db/schema";
import { UNLEARNED } from "@/lib/dig/taste";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Tables moved by rewriting client_id (favorites and taste_profiles have their own rules; setlist_tracks follow their set). */
const MOVED_TABLES = [
  "gigs", "setlists", "comparison_history", "gig_pool_tracks", "gig_bench_tracks", "track_reactions",
  "perform_sessions", "perform_events", "guest_requests", "research_runs", "festival_lookups",
] as const satisfies readonly TableName[];

/** Tables with their own merge rules (20261209080000): one feed per visitor; seeded residencies dedupe by seed_key. */
const SPECIAL_TABLES = new Set<string>(["favorites", "taste_profiles", "gig_feeds", "venues", "share_tokens", ...MOVED_TABLES]);

/** Every per-visitor table, as `client_data_counts` finds them: each one with a client_id column. */
const COUNTED_TABLES = (Object.keys(MOCK_TABLES) as TableName[]).filter(
  (name) => (MOCK_TABLES[name].columns as readonly string[]).includes("client_id") && name !== "account_links" && name !== "client_claims"
);

export class RpcError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

function counts(tables: MockTables, clientId: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const table of COUNTED_TABLES) out[table] = tables[table].filter((row) => row.client_id === clientId).length;
  const sets = new Set(tables.setlists.filter((s) => s.client_id === clientId).map((s) => s.id));
  out.setlist_tracks = tables.setlist_tracks.filter((t) => sets.has(t.setlist_id)).length;
  return out;
}

const claimJson = (claim: Row, status: string) => ({
  status,
  mode: claim.mode,
  canonical_client_id: claim.canonical_client_id,
  moved: claim.moved,
  kept: claim.kept,
  claimed_at: claim.claimed_at,
});

function seeded(clientId: string): MockTables {
  ensureClientSeeded(clientId);
  return mockDb().tables;
}

export const CLAIM_RPC: Record<string, (args: Row) => unknown> = {
  client_data_counts({ p_client_id }) {
    return counts(seeded(String(p_client_id)), String(p_client_id));
  },

  account_claim_preview({ p_user_id, p_client_id }) {
    const clientId = String(p_client_id);
    const tables = seeded(clientId);
    const canonical = tables.account_links.find((l) => l.user_id === p_user_id)?.client_id as string | undefined;
    const claimed = tables.client_claims.find((c) => c.client_id === clientId);
    return {
      canonical_client_id: canonical ?? null,
      claim: !claimed
        ? null
        : claimed.user_id === p_user_id
          ? { mine: true, mode: claimed.mode, canonical_client_id: claimed.canonical_client_id, claimed_at: claimed.claimed_at }
          : { mine: false },
      device: claimed ? null : counts(tables, clientId),
      account: canonical ? counts(seeded(canonical), canonical) : null,
    };
  },

  claim_client_data({ p_user_id, p_client_id, p_mode = "claim" }) {
    if (typeof p_user_id !== "string" || !UUID_RE.test(p_user_id) || typeof p_client_id !== "string" || !UUID_RE.test(p_client_id)) {
      throw new RpcError("22023", "claim_client_data: a user id and a visitor id (uuid) are required");
    }
    if (p_mode !== "claim" && p_mode !== "merge") throw new RpcError("22023", "claim_client_data: mode must be claim or merge");
    const db = mockDb();
    seeded(p_client_id);

    const existing = db.tables.client_claims.find((c) => c.client_id === p_client_id);
    if (existing) return existing.user_id === p_user_id ? claimJson(existing, "already") : { status: "taken" };

    const stamp = new Date().toISOString();
    const canonical = db.tables.account_links.find((l) => l.user_id === p_user_id)?.client_id as string | undefined;
    if (!canonical) {
      const claim = { client_id: p_client_id, user_id: p_user_id, canonical_client_id: p_client_id, mode: "claim", moved: counts(db.tables, p_client_id), kept: {}, claimed_at: stamp };
      db.tables = {
        ...db.tables,
        account_links: [...db.tables.account_links, { user_id: p_user_id, client_id: p_client_id, created_at: stamp }],
        client_claims: [...db.tables.client_claims, claim],
      };
      markDirty();
      return claimJson(claim, "claimed");
    }
    if (p_mode === "claim") return { status: "needs_merge", canonical_client_id: canonical };

    seeded(canonical);
    const tables: MockTables = { ...db.tables };
    const moved: Record<string, number> = {};
    const kept: Record<string, number> = {};
    const rekey = (row: Row): Row => ({ ...row, client_id: canonical });

    const owned = new Set(tables.favorites.filter((f) => f.client_id === canonical).map((f) => f.spotify_id));
    const isDuplicate = (f: Row) => f.client_id === p_client_id && owned.has(f.spotify_id);
    kept.favorites = tables.favorites.filter(isDuplicate).length;
    moved.favorites = tables.favorites.filter((f) => f.client_id === p_client_id && !owned.has(f.spotify_id)).length;
    tables.favorites = tables.favorites.map((f) => (f.client_id === p_client_id && !isDuplicate(f) ? rekey(f) : f));

    const accountHasTaste = tables.taste_profiles.some((t) => t.client_id === canonical);
    const deviceTaste = tables.taste_profiles.filter((t) => t.client_id === p_client_id).length;
    if (accountHasTaste) {
      kept.taste_profiles = deviceTaste;
      moved.taste_profiles = 0;
      // The device's 🔥/🧊 taught the profile that stays behind: under the account's they count for nothing (20261209150000).
      const learned = (r: Row) => r.client_id === p_client_id && (r.reaction === "fire" || r.reaction === "ice");
      const asObject = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {});
      tables.track_reactions = tables.track_reactions.map((r) => (learned(r) ? { ...r, track: { ...asObject(r.track), taste_reset_at: UNLEARNED } } : r));
    } else {
      moved.taste_profiles = deviceTaste;
      tables.taste_profiles = tables.taste_profiles.map((t) => (t.client_id === p_client_id ? rekey(t) : t));
    }

    moved.setlist_tracks = counts(tables, p_client_id).setlist_tracks;
    // The device's backup link (visitor-wide) is turned off and stays behind; its gig and session links move (20261209150000).
    const isBackupLink = (t: Row) => t.client_id === p_client_id && t.scope === "backup";
    tables.share_tokens = tables.share_tokens.map((t) => (isBackupLink(t) ? { ...t, revoked_at: t.revoked_at ?? stamp } : t));
    kept.share_tokens = tables.share_tokens.filter(isBackupLink).length;
    moved.share_tokens = tables.share_tokens.filter((t) => t.client_id === p_client_id && !isBackupLink(t)).length;
    tables.share_tokens = tables.share_tokens.map((t) => (t.client_id === p_client_id && !isBackupLink(t) ? rekey(t) : t));
    for (const table of MOVED_TABLES) {
      moved[table] = tables[table].filter((row) => row.client_id === p_client_id).length;
      tables[table] = tables[table].map((row) => (row.client_id === p_client_id ? rekey(row) : row));
    }

    // The phases 10–18 track's tables (20261209080000_accounts_claim_all_tables.sql).
    const deviceFeeds = tables.gig_feeds.filter((f) => f.client_id === p_client_id).length;
    if (tables.gig_feeds.some((f) => f.client_id === canonical)) {
      kept.gig_feeds = deviceFeeds;
      moved.gig_feeds = 0;
    } else {
      moved.gig_feeds = deviceFeeds;
      tables.gig_feeds = tables.gig_feeds.map((f) => (f.client_id === p_client_id ? rekey(f) : f));
    }
    const accountVenue = new Map(tables.venues.filter((v) => v.client_id === canonical && v.seed_key).map((v) => [v.seed_key, v.id]));
    const duplicateVenue = (v: Row) => v.client_id === p_client_id && v.seed_key != null && accountVenue.has(v.seed_key);
    const repoint = new Map(tables.venues.filter(duplicateVenue).map((v) => [v.id, accountVenue.get(v.seed_key)]));
    tables.gigs = tables.gigs.map((g) => (g.client_id === canonical && repoint.has(g.venue_id) ? { ...g, venue_id: repoint.get(g.venue_id) } : g));
    kept.venues = tables.venues.filter(duplicateVenue).length;
    moved.venues = tables.venues.filter((v) => v.client_id === p_client_id && !duplicateVenue(v)).length;
    tables.venues = tables.venues.map((v) => (v.client_id === p_client_id && !duplicateVenue(v) ? rekey(v) : v));
    for (const table of COUNTED_TABLES.filter((name) => !SPECIAL_TABLES.has(name))) {
      moved[table] = tables[table].filter((row) => row.client_id === p_client_id).length;
      tables[table] = tables[table].map((row) => (row.client_id === p_client_id ? rekey(row) : row));
    }

    const claim = { client_id: p_client_id, user_id: p_user_id, canonical_client_id: canonical, mode: "merge", moved, kept, claimed_at: stamp };
    tables.client_claims = [...tables.client_claims, claim];
    db.tables = tables;
    markDirty();
    return claimJson(claim, "merged");
  },
};
